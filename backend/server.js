require('dotenv').config();
process.on('uncaughtException', (err) => {
  console.error('💥 UNCAUGHT EXCEPTION — keeping process alive:', err.stack || err.message);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('💥 UNHANDLED REJECTION — keeping process alive:', reason);
});

const validateEnv = require('./src/config/envValidator');
validateEnv();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { MessageMedia } = require('whatsapp-web.js');
const fs = require('fs');

// ── Modular configs ──────────────────────────────────────────────
const { uploadToR2 } = require('./src/config/r2');
const { upload } = require('./src/config/multer');

// ── Modular repositories ─────────────────────────────────────────
const ProfileRepository = require('./src/repositories/ProfileRepository');
const TemplateRepository = require('./src/repositories/TemplateRepository');
const CampaignRepository = require('./src/repositories/CampaignRepository');

// ── Modular services & sockets ───────────────────────────────────
const WhatsAppService  = require('./src/services/WhatsAppService');
const SocketManager    = require('./src/sockets/SocketManager');
const CampaignService  = require('./src/services/CampaignService');
const PaymentService   = require('./src/services/PaymentService');

// ── App & Server Setup ───────────────────────────────────────────
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();

// Trust reverse proxy (e.g. ngrok, load balancer) for rate limiting client IP parsing
app.set('trust proxy', 1);

// ── Security Middleware ───────────────────────────────────────────
// Hide Express fingerprint and set standard security headers
app.use(helmet());

// Apply aggressive rate limiting to prevent queue/API flooding
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 200, // Limit each IP to 200 requests per `window`
  standardHeaders: true, 
  legacyHeaders: false, 
  message: { error: 'Too many requests. Please try again later.', code: 'RATE_LIMIT_EXCEEDED' }
});
app.use('/api/', apiLimiter);

app.use(cors({ origin: '*' }));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ── Bootstrap: wire SocketManager to io ─────────────────────────
// This registers all socket event handlers and sessionBus listeners in one call.
SocketManager.init(io);

// ── Bootstrap: auto-load connected sessions ──────────────────────
// Throttled (2 concurrent / 8s delay) — prevents OOM storms on restart.
WhatsAppService.autoLoadSessions().catch(err => {
  console.error('❌ autoLoadSessions failed:', err.message);
});

// ── Bootstrap: recover orphaned campaigns from previous process ───
// Finds queued/running campaigns abandoned by a previous server crash
// and re-enters their execution or issues refunds as appropriate.
CampaignService.recoverOrphanedCampaigns().catch(err => {
  console.error('❌ Campaign recovery scan failed:', err.message);
});

// ────────────────────────────────────────────────────────────────
// HTTP Routes
// ────────────────────────────────────────────────────────────────

// Health Check
app.get('/ping', (req, res) => res.send('pong'));

// ── Auth Middleware ──────────────────────────────────────────────
const { requireAuth, hydrateProfile, handleAuthError } = require('./src/middleware/authMiddleware');

// ── Templates ────────────────────────────────────────────────────

app.post('/api/templates/create', requireAuth, hydrateProfile, upload.single('file'), async (req, res) => {
  const { title, content } = req.body;
  const profileId = req.profile.id; // SECURE: Derived from JWT DB Hydration
  console.log(`📝 Creating template: "${title}" for user UUID: ${profileId}`);

  let mediaUrl = null;
  let mediaType = null;

  try {
    if (req.file) {
      console.log('☁️ Uploading media to Cloudflare R2...');
      mediaUrl = await uploadToR2(req.file.path, req.file.originalname, req.file.mimetype);
      mediaType = req.file.mimetype.split('/')[0];
      console.log('✅ R2 Upload success:', mediaUrl);
    }

    const template = await TemplateRepository.createTemplate({
      profileId, title, content, mediaUrl, mediaType
    });

    res.status(200).json({ success: true, template });
  } catch (err) {
    console.error('💥 Template save failed:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    // Always clean up temp file regardless of success/failure
    if (req.file) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
  }
});

app.get('/api/templates/list', requireAuth, hydrateProfile, async (req, res) => {
  const profileId = req.profile.id; // SECURE
  try {
    const templates = await TemplateRepository.getTemplatesByProfileId(profileId);
    res.status(200).json({ templates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Dashboard ─────────────────────────────────────────────────────

app.get('/api/dashboard', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const profile = req.profile; // SECURE
    const messagesSent = await CampaignRepository.countSentMessagesByProfileId(profile.id);
    const activeCampaigns = await CampaignRepository.countActiveCampaignsByProfileId(profile.id);

    // Query live in-memory state from WhatsAppService (no direct clients access)
    // We pass clerkId here because Session linked sessions map to Clerk IDs currently
    const liveSessions = WhatsAppService.getSessionsForProfile(req.clerkId);
    const activeSessions = liveSessions.length;

    res.status(200).json({
      credits: profile?.credits || 0,
      messagesSent: messagesSent || 0,
      activeCampaigns: activeCampaigns || 0,
      whatsappStatus: activeSessions > 0 ? 'Connected' : 'Unlinked',
      activeSessions
    });
  } catch (err) {
    console.error('Stats Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Campaign History ──────────────────────────────────────────────

app.get('/api/campaigns', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const profile = req.profile; // SECURE
    const campaigns = await CampaignRepository.getCampaignsByProfileId(profile.id);
    res.status(200).json({ campaigns });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/campaigns/details/:id', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const campaign = await CampaignRepository.getCampaignById(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    
    // STRICT OWNERSHIP VALIDATION
    if (campaign.profile_id !== req.profile.id) {
      return res.status(403).json({ error: 'Unauthorized access to campaign details.' });
    }

    const contacts = await CampaignRepository.getCampaignContacts(req.params.id);
    res.status(200).json({ ...campaign, contacts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Campaign Start (V2 Submission Flow) ──────────────────────────
//
// Flow: draft → bulk contacts → reserve credits → queued → execute
// All orchestration logic lives in CampaignService.
// This controller is intentionally thin: parse → delegate → respond.

app.post('/api/campaign/start', requireAuth, hydrateProfile, upload.single('file'), async (req, res) => {
  const {
    sessionId,          // WhatsApp session name
    contacts: contactsRaw,
    message,
    mediaUrl,
    name: campaignName,
    idempotency_key: idempotencyKey
  } = req.body;

  const contacts = JSON.parse(contactsRaw || '[]');

  try {
    const result = await CampaignService.submitCampaign({
      clerkProfileId:    req.clerkId,
      profileUuid:       req.profile.id,
      sessionId,
      campaignName,
      message,
      contacts,
      mediaUrl:          mediaUrl || null,
      uploadedFilePath:  req.file?.path        || null,
      uploadedFileName:  req.file?.originalname || null,
      uploadedFileMime:  req.file?.mimetype     || null,
      idempotencyKey:    idempotencyKey        || null,
    });

    res.status(200).json({
      success:      true,
      dbCampaignId: result.campaignId,
      status:       result.status,
      idempotent:   result.idempotent,
      warning:      result.warning,
      message:      result.message
    });

  } catch (err) {
    // Clean up temp file on any error path
    if (req.file) try { fs.unlinkSync(req.file.path); } catch (_) {}

    const statusMap = {
      'SESSION_NOT_READY':    400,
      'INSUFFICIENT_CREDITS': 402,
      'NO_CONTACTS':          400,
      'RESERVATION_FAILED':   402,
    };
    const httpStatus = statusMap[err.code] || 500;
    console.error(`[/api/campaign/start] ${err.code || 'ERROR'}:`, err.message);
    res.status(httpStatus).json({ error: err.message });
  }
});

// ── Campaign Cancel ───────────────────────────────────────────────

app.post('/api/campaign/:id/cancel', requireAuth, hydrateProfile, async (req, res) => {
  const { id: campaignId } = req.params;
  try {
    const campaign = await CampaignRepository.getCampaignById(campaignId);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    // STRICT OWNERSHIP VALIDATION
    if (campaign.profile_id !== req.profile.id) {
      return res.status(403).json({ error: 'Unauthorized cancellation attempt.' });
    }

    const terminal = new Set(['completed', 'partially_completed', 'failed', 'cancelled']);
    if (terminal.has(campaign.status)) {
      return res.status(409).json({
        error: `Cannot cancel a campaign in '${campaign.status}' state.`
      });
    }

    // Signal in-process execution loop to stop after current contact
    CampaignService.requestCancellation(campaignId);

    // For queued campaigns (not yet running), cancel immediately
    if (campaign.status === 'queued') {
      await CampaignRepository.skipPendingContacts(campaignId);
      await CampaignRepository.refundCredits(
        campaign.profile_id, campaignId,
        campaign.credits_reserved || 0,
        'Campaign cancelled before execution',
        `cancel:${campaignId}`
      );
      await CampaignRepository.transitionStatus(campaignId, 'queued', 'cancelled');
    }

    res.status(200).json({ success: true, message: 'Cancellation signal sent.' });
  } catch (err) {
    console.error(`[/api/campaign/${campaignId}/cancel]:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Billing & Razorpay Integration ────────────────────────────────
app.post('/api/billing/razorpay/create-topup', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const { amountINR } = req.body;
    const parsedAmount = parseFloat(amountINR);
    if (isNaN(parsedAmount) || parsedAmount < 1) {
      return res.status(400).json({ error: 'Invalid amount' });
    }
    const order = await PaymentService.createTopupOrder(req.profile.id, parsedAmount);
    res.status(200).json({ success: true, order });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/billing/razorpay/create-subscription', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const { tier } = req.body;
    if (tier !== 'SCALE' && tier !== 'GROWTH') {
      return res.status(400).json({ error: 'Invalid subscription tier' });
    }
    const order = await PaymentService.createSubscriptionOrder(req.profile.id, tier);
    res.status(200).json({ success: true, order });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/billing/razorpay/webhook', async (req, res) => {
  try {
    // 1. Verify Signature
    const signature = req.headers['x-razorpay-signature'];
    const isValid = PaymentService.verifyWebhookSignature(JSON.stringify(req.body), signature);
    
    if (!isValid) {
      console.warn('⚠️ Invalid Razorpay webhook signature detected.');
      return res.status(400).send('Invalid signature');
    }

    // 2. Process Webhook Asynchronously (don't block Razorpay)
    PaymentService.handleWebhook(req.body).catch(err => {
      console.error('Webhook processing failed:', err.message);
    });

    res.status(200).send('OK');
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).send('Internal Error');
  }
});

// ── Billing: Subscription State ────────────────────────────────────
// Returns the user's full subscription state + policy constraints.
// Powers the Subscription Management UI.
app.get('/api/billing/subscription', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const PolicyResolver = require('./src/services/PolicyResolver');

    const [policy, subResult, paymentResult] = await Promise.all([
      PolicyResolver.resolveOperationalPolicy(req.profile.id),
      supabase
        .from('subscriptions')
        .select('*')
        .eq('profile_id', req.profile.id)
        .maybeSingle(),
      supabase
        .from('payment_transactions')
        .select('id')
        .eq('profile_id', req.profile.id)
        .eq('status', 'CAPTURED')
        .limit(1)
    ]);

    const sub = subResult.data;
    const hasPurchaseHistory = paymentResult.data && paymentResult.data.length > 0;

    // Compute grace period countdown if PAST_DUE
    let gracePeriodEndsAt = null;
    let gracePeriodHoursLeft = null;
    if (sub?.status === 'PAST_DUE' && sub?.updated_at) {
      const gracePeriodHours = 72;
      const gracePeriodEnd = new Date(new Date(sub.updated_at).getTime() + gracePeriodHours * 60 * 60 * 1000);
      gracePeriodEndsAt = gracePeriodEnd.toISOString();
      gracePeriodHoursLeft = Math.max(0, Math.round((gracePeriodEnd - Date.now()) / 1000 / 60 / 60));
    }

    res.status(200).json({
      success: true,
      subscription: sub || null,
      hasPurchaseHistory,
      policy: {
        tier: policy.tier,
        status: policy.status,
        maxSessions: policy.maxSessions,
        maxActiveCampaigns: policy.maxActiveCampaigns,
        queuePriority: policy.queuePriority,
        watermarkEnforced: policy.watermarkEnforced,
        concurrencyLimit: policy.concurrencyLimit,
      },
      gracePeriod: gracePeriodEndsAt ? {
        endsAt: gracePeriodEndsAt,
        hoursLeft: gracePeriodHoursLeft,
      } : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Billing: Wallet State ──────────────────────────────────────────
// Returns the current split-wallet balances for the authenticated user.
// Used on initial page load; realtime updates are pushed via WebSocket.
app.get('/api/billing/wallet', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const { data, error } = await supabase
      .from('profiles')
      .select('monthly_credits, topup_credits, reserved_credits')
      .eq('id', req.profile.id)
      .single();

    if (error) throw error;

    const { data: expiringBalances } = await supabase
      .from('credit_balances')
      .select('amount, expires_at')
      .eq('profile_id', req.profile.id)
      .in('type', ['FREE', 'PLAN'])
      .gt('amount', 0)
      .not('expires_at', 'is', null)
      .order('expires_at', { ascending: true })
      .limit(1);

    const nextExpiringAmount = expiringBalances && expiringBalances.length > 0 ? expiringBalances[0].amount : 0;
    const nextExpiringDate = expiringBalances && expiringBalances.length > 0 ? expiringBalances[0].expires_at : null;

    res.status(200).json({
      success: true,
      wallet: {
        monthly: data.monthly_credits || 0,
        topup: data.topup_credits || 0,
        reserved: data.reserved_credits || 0,
        nextExpiringAmount,
        nextExpiringDate
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Billing: Transaction Ledger ────────────────────────────────────
// Returns paginated, time-ordered credit_transactions for the user.
// Supports ?type= filter for TOPUP | RESERVATION | REFUND | RENEWAL | ALL
app.get('/api/billing/transactions', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const page  = parseInt(req.query.page  || '1');
    const limit = parseInt(req.query.limit || '25');
    const type  = req.query.type || 'ALL'; // ALL or specific type
    const offset = (page - 1) * limit;

    let query = supabase
      .from('credit_transactions')
      .select('*', { count: 'exact' })
      .eq('profile_id', req.profile.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (type !== 'ALL') {
      query = query.eq('type', type);
    }

    const { data, error, count } = await query;
    if (error) throw error;

    res.status(200).json({
      success: true,
      transactions: data || [],
      pagination: {
        page,
        limit,
        total: count || 0,
        pages: Math.ceil((count || 0) / limit),
        hasMore: offset + limit < (count || 0)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Session Health & Reputation Intelligence ────────────────────────
// Returns enriched reputation data for all sessions belonging to this user.
// Includes warmup stage, throughput multiplier, circuit-breaker state.
app.get('/api/sessions/health', requireAuth, hydrateProfile, async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const ReputationEngine = require('./src/services/ReputationEngine');
    const PolicyResolver = require('./src/services/PolicyResolver');
    
    // Resolve policy constraints for this user
    const policy = await PolicyResolver.resolveOperationalPolicy(req.profile.id);

    // Fetch all reputation records for this user's sessions
    const { data: reputations, error } = await supabase
      .from('whatsapp_session_reputation')
      .select('*')
      .eq('profile_id', req.profile.id)
      .order('first_connected_at', { ascending: false });

    if (error) throw error;

    // Enrich each record with computed display fields
    const enriched = (reputations || []).map(rep => {
      const firstConnected = new Date(rep.first_connected_at);
      const daysActive = Math.floor((Date.now() - firstConnected.getTime()) / (1000 * 60 * 60 * 24)) + 1;

      // Warmup stage
      let warmupStage = null;
      let dailyLimit = policy.dailyMessageLimit; // Default to the plan's limit

      if (daysActive === 1) { warmupStage = 'DAY_1'; dailyLimit = dailyLimit ? Math.min(50, dailyLimit) : 50; }
      else if (daysActive === 2) { warmupStage = 'DAY_2'; dailyLimit = dailyLimit ? Math.min(200, dailyLimit) : 200; }
      else if (daysActive === 3) { warmupStage = 'DAY_3'; dailyLimit = dailyLimit ? Math.min(500, dailyLimit) : 500; }
      const isWarmupPhase = daysActive <= 3;

      // Throughput multiplier
      const totalAttempts = (rep.total_sent || 0) + (rep.total_failed || 0);
      const failureRate = totalAttempts > 0 ? rep.total_failed / totalAttempts : 0;
      let throughputMultiplier = 1.0;
      let throughputLabel = 'Normal';
      if (rep.status === 'RESTRICTED') { throughputMultiplier = 0.2; throughputLabel = 'Circuit Breaker'; }
      else if (failureRate > 0.15 || (rep.disconnect_count || 0) > 5) { throughputMultiplier = 0.5; throughputLabel = 'Degraded (2x delay)'; }
      else if (rep.total_sent > 1000 && failureRate < 0.05 && (rep.disconnect_count || 0) < 2) { throughputMultiplier = 1.25; throughputLabel = 'Trusted (0.8x delay)'; }

      // Survivability score 0–100
      const baseScore = Math.max(0, 100 - Math.round(failureRate * 200) - (rep.disconnect_count || 0) * 5);
      const survivabilityScore = Math.min(100, Math.max(0, baseScore));

      // Safe remaining sends today
      const safeRemaining = isWarmupPhase ? Math.max(0, dailyLimit - (rep.total_sent || 0)) : null;

      return {
        ...rep,
        daysActive,
        warmupStage,
        dailyLimit,
        isWarmupPhase,
        safeRemaining,
        failureRate: Math.round(failureRate * 100),
        throughputMultiplier,
        throughputLabel,
        survivabilityScore,
      };
    });

    res.status(200).json({ success: true, sessions: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Admin / Health Observability Endpoints ─────────────────────────
const { requireRole } = require('./src/middleware/rbac');

// 1. Financial Ledger API
app.get('/api/admin/financials/ledger', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const page = parseInt(req.query.page || '1');
  const limit = parseInt(req.query.limit || '20');
  const offset = (page - 1) * limit;

  try {
    const supabase = require('./src/config/supabase');
    const fs = require('fs');
    const path = require('path');
    
    // Fetch ledger entries
    const { data: ledger, error, count } = await supabase
      .from('credit_transactions')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;

    // Fetch aggregate financial totals
    const { data: totals, error: totalsErr } = await supabase
      .from('campaigns')
      .select('credits_reserved, credits_refunded, credits_consumed');

    if (totalsErr) throw totalsErr;

    const summary = totals.reduce(
      (acc, curr) => {
        acc.totalReserved += curr.credits_reserved || 0;
        acc.totalRefunded += curr.credits_refunded || 0;
        acc.totalConsumed += curr.credits_consumed || 0;
        return acc;
      },
      { totalReserved: 0, totalRefunded: 0, totalConsumed: 0 }
    );

    // Fetch payment transactions for revenue stats
    const { data: payments, error: paymentsErr } = await supabase
      .from('payment_transactions')
      .select('*')
      .eq('status', 'CAPTURED');

    // Fetch profiles & whatsapp_sessions for user stats
    const { data: profiles, error: profilesErr } = await supabase
      .from('profiles')
      .select('id, created_at, role');

    const { data: sessions, error: sessionsErr } = await supabase
      .from('whatsapp_sessions')
      .select('profile_id, status');

    // Read manual spends from local file
    const SPENDS_FILE = path.join(__dirname, 'data', 'manual_spends.json');
    let manualSpends = [];
    try {
      if (fs.existsSync(SPENDS_FILE)) {
        manualSpends = JSON.parse(fs.readFileSync(SPENDS_FILE, 'utf8') || '[]');
      }
    } catch (e) {
      console.error('Error loading manual spends:', e);
    }

    // Process time-based revenue (from payments)
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    
    // Helper to get start of quarter
    const currentQuarterMonth = Math.floor(now.getMonth() / 3) * 3;
    const startOfQuarter = new Date(now.getFullYear(), currentQuarterMonth, 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    let revMonth = 0;
    let revQuarter = 0;
    let revYear = 0;
    let revLifetime = 0;

    if (payments && !paymentsErr) {
      payments.forEach(p => {
        const amt = (p.amount_inr_paise || 0) / 100; // convert paise to INR
        const pDate = new Date(p.created_at);
        revLifetime += amt;
        if (pDate >= startOfMonth) revMonth += amt;
        if (pDate >= startOfQuarter) revQuarter += amt;
        if (pDate >= startOfYear) revYear += amt;
      });
    }

    // User counts
    const registeredUsers = profiles ? profiles.filter(p => p.role !== 'admin').length : 0;
    
    // Active user definition: has a connected whatsapp session
    const activeUserIds = new Set(
      sessions
        ? sessions.filter(s => s.status === 'connected').map(s => s.profile_id)
        : []
    );
    const activeUsers = profiles ? profiles.filter(p => p.role !== 'admin' && activeUserIds.has(p.id)).length : 0;
    const inactiveUsers = Math.max(0, registeredUsers - activeUsers);

    // Spends calculations
    const creditsConsumed = summary.totalConsumed; // We can count 1 credit = 1 INR for infrastructure / messages
    const manualSpendsTotal = manualSpends.reduce((acc, curr) => acc + (curr.amount || 0), 0);
    const totalSpends = creditsConsumed + manualSpendsTotal;

    // Profitability
    const netProfit = revLifetime - totalSpends;

    res.status(200).json({
      success: true,
      ledger,
      pagination: {
        page,
        limit,
        total: count || 0,
        pages: Math.ceil((count || 0) / limit)
      },
      summary,
      metrics: {
        revenue: {
          thisMonth: revMonth,
          thisQuarter: revQuarter,
          thisYear: revYear,
          lifetime: revLifetime
        },
        users: {
          registered: registeredUsers,
          active: activeUsers,
          inactive: inactiveUsers
        },
        spends: {
          creditsConsumed,
          manualSpends: manualSpendsTotal,
          totalSpends
        },
        profitability: {
          netProfit
        }
      },
      manualSpends
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Financial Payments API (Admin View)
app.get('/api/admin/financials/payments', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const page = parseInt(req.query.page || '1');
  const limit = parseInt(req.query.limit || '50');
  const offset = (page - 1) * limit;

  try {
    const supabase = require('./src/config/supabase');
    
    // Fetch payment transactions with joined profile data
    const { data: payments, error, count } = await supabase
      .from('payment_transactions')
      .select(`
        *,
        profiles:profile_id (
          id,
          first_name,
          last_name,
          email
        )
      `, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;

    res.status(200).json({
      success: true,
      payments,
      total: count,
      page,
      limit
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Record Manual Spend
app.post('/api/admin/financials/manual-spend', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), (req, res) => {
  const { amount, category, description, date } = req.body;
  if (!amount || isNaN(amount)) {
    return res.status(400).json({ error: 'Valid amount is required.' });
  }

  try {
    const fs = require('fs');
    const path = require('path');
    const SPENDS_FILE = path.join(__dirname, 'data', 'manual_spends.json');
    
    let manualSpends = [];
    if (fs.existsSync(SPENDS_FILE)) {
      manualSpends = JSON.parse(fs.readFileSync(SPENDS_FILE, 'utf8') || '[]');
    }

    const newSpend = {
      id: 'spend_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
      amount: parseFloat(amount),
      category: category || 'General',
      description: description || '',
      date: date || new Date().toISOString()
    };

    manualSpends.push(newSpend);
    fs.writeFileSync(SPENDS_FILE, JSON.stringify(manualSpends, null, 2), 'utf8');

    res.status(200).json({ success: true, spend: newSpend });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1.3 Delete manual spend endpoint
app.delete('/api/admin/financials/spends/:id', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const fs = require('fs');
    const path = require('path');
    const SPENDS_FILE = path.join(__dirname, 'data', 'manual_spends.json');
    
    if (fs.existsSync(SPENDS_FILE)) {
      let manualSpends = JSON.parse(fs.readFileSync(SPENDS_FILE, 'utf8') || '[]');
      const filteredSpends = manualSpends.filter(s => s.id !== req.params.id);
      fs.writeFileSync(SPENDS_FILE, JSON.stringify(filteredSpends, null, 2), 'utf8');
    }
    res.status(200).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Infrastructure Metrics API
app.get('/api/admin/infrastructure/metrics', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const { getQueueConnection } = require('./src/config/redis');
    const BrowserWatchdog = require('./src/watchdogs/BrowserWatchdog');
    
    const redis = getQueueConnection();
    const redisPing = await redis.ping().catch(() => 'disconnected');

    const totalMem = process.memoryUsage();
    const cpuUsage = process.cpuUsage();
    
    // Count active Chromium browsers dynamically
    const chromiumCount = await BrowserWatchdog._countChromiumProcesses();
    const activeSessions = Object.keys(WhatsAppService.sessions || {}).length;

    // Evaluate operational safety flags
    const memoryPressureWarning = totalMem.rss > 1.5 * 1024 * 1024 * 1024; // > 1.5GB
    const zombieBrowserAlert = chromiumCount > activeSessions * 1.5 + 1;

    res.status(200).json({
      success: true,
      statusFlags: {
        redisDisconnected: redisPing !== 'PONG',
        zombieBrowserAlert,
        memoryPressureWarning,
      },
      metrics: {
        redis: redisPing === 'PONG' ? 'connected' : 'disconnected',
        activeSessions,
        chromiumInstances: chromiumCount,
        memory: {
          rss: `${Math.round(totalMem.rss / 1024 / 1024)} MB`,
          heapTotal: `${Math.round(totalMem.heapTotal / 1024 / 1024)} MB`,
          heapUsed: `${Math.round(totalMem.heapUsed / 1024 / 1024)} MB`
        },
        cpu: cpuUsage
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Queue Health API
app.get('/api/admin/queues/health', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const { campaignQueue } = require('./src/queues/campaignQueue');
    const { messageQueue } = require('./src/queues/messageQueue');
    
    const campaignCounts = await campaignQueue.getJobCounts();
    const messageCounts = await messageQueue.getJobCounts();
    
    const queueBackpressure = campaignCounts.waiting > 50 || messageCounts.waiting > 500;

    const { getQueueConnection } = require('./src/config/redis');
    const redis = getQueueConnection();
    const drainModeActive = (await redis.get('pingflow:drain_mode')) === '1';

    res.status(200).json({
      success: true,
      statusFlags: {
        queueBackpressure,
        drainModeActive
      },
      campaignQueue: campaignCounts,
      messageQueue: messageCounts
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Reconciliation Status API
app.get('/api/admin/reconciliation/status', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const QueueReconciler = require('./src/reconciliation/QueueReconciler');
    const FinancialReconciler = require('./src/reconciliation/FinancialReconciler');

    const reconciliationMismatch = FinancialReconciler.anomaliesFound > 0;

    res.status(200).json({
      success: true,
      statusFlags: {
        reconciliationMismatch
      },
      reconciliation: {
        queue: {
          lastRun: QueueReconciler.lastRun,
          campaignsRecovered: QueueReconciler.recoveredCount,
          errors: QueueReconciler.activeErrors
        },
        financial: {
          lastRun: FinancialReconciler.lastRun,
          anomaliesFound: FinancialReconciler.anomaliesFound,
          errors: FinancialReconciler.activeErrors
        }
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Worker Health API
app.get('/api/admin/workers/health', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const { getQueueConnection } = require('./src/config/redis');
    const { campaignQueue } = require('./src/queues/campaignQueue');
    const { messageQueue } = require('./src/queues/messageQueue');
    
    const redis = getQueueConnection();
    const ping = await redis.ping().catch(() => 'disconnected');
    
    const campaignWorkers = await campaignQueue.getWorkers();
    const messageWorkers = await messageQueue.getWorkers();

    const workerStalled = campaignWorkers.length === 0 || messageWorkers.length === 0;

    res.status(200).json({
      success: true,
      statusFlags: {
        workerStalled
      },
      redisStatus: ping === 'PONG' ? 'connected' : 'disconnected',
      activeWorkers: {
        campaignWorkers: campaignWorkers.length,
        messageWorkers: messageWorkers.length
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. User Management API (GET all registered user profiles)
app.get('/api/admin/users', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const users = await ProfileRepository.getAllProfiles();
    res.status(200).json({ success: true, users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Credits Top-up / Adjustment API (Atomically adds/deducts credits)
app.post('/api/admin/users/:id/credits', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  const { amount, description } = req.body;
  try {
    const newBalance = await ProfileRepository.addCredits(req.params.id, parseInt(amount), description);
    res.status(200).json({ success: true, newBalance });
  } catch (err) {
    console.error('💥 Credit update failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// 9. Campaign Retrieval API (GET all campaign dispatches in system)
app.get('/api/admin/campaigns', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const { data, error } = await supabase
      .from('campaigns')
      .select('*, profiles(full_name, email)')
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.status(200).json({ success: true, campaigns: data || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. WhatsApp Node Session Health API (GET all active session reputations)
app.get('/api/admin/sessions/health', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const supabase = require('./src/config/supabase');
    const { data: reputations, error } = await supabase
      .from('whatsapp_session_reputation')
      .select('*, profiles(full_name, email)')
      .order('first_connected_at', { ascending: false });

    if (error) throw error;

    const enriched = (reputations || []).map(rep => {
      const firstConnected = new Date(rep.first_connected_at);
      const daysActive = Math.floor((Date.now() - firstConnected.getTime()) / (1000 * 60 * 60 * 24)) + 1;

      // Warmup stage
      let warmupStage = null;
      let dailyLimit = null;
      if (daysActive === 1) { warmupStage = 'DAY_1'; dailyLimit = 50; }
      else if (daysActive === 2) { warmupStage = 'DAY_2'; dailyLimit = 200; }
      else if (daysActive === 3) { warmupStage = 'DAY_3'; dailyLimit = 500; }
      const isWarmupPhase = daysActive <= 3;

      // Throughput multiplier
      const totalAttempts = (rep.total_sent || 0) + (rep.total_failed || 0);
      const failureRate = totalAttempts > 0 ? rep.total_failed / totalAttempts : 0;
      let throughputMultiplier = 1.0;
      let throughputLabel = 'Normal';
      if (rep.status === 'RESTRICTED') { throughputMultiplier = 0.2; throughputLabel = 'Circuit Breaker'; }
      else if (failureRate > 0.15 || (rep.disconnect_count || 0) > 5) { throughputMultiplier = 0.5; throughputLabel = 'Degraded (2x delay)'; }
      else if (rep.total_sent > 1000 && failureRate < 0.05 && (rep.disconnect_count || 0) < 2) { throughputMultiplier = 1.25; throughputLabel = 'Trusted (0.8x delay)'; }

      // Survivability score 0–100
      const baseScore = Math.max(0, 100 - Math.round(failureRate * 200) - (rep.disconnect_count || 0) * 5);
      const survivabilityScore = Math.min(100, Math.max(0, baseScore));

      // Safe remaining sends today
      const safeRemaining = isWarmupPhase ? Math.max(0, dailyLimit - (rep.total_sent || 0)) : null;

      return {
        ...rep,
        daysActive,
        warmupStage,
        dailyLimit,
        isWarmupPhase,
        safeRemaining,
        failureRate: Math.round(failureRate * 100),
        throughputMultiplier,
        throughputLabel,
        survivabilityScore,
      };
    });

    res.status(200).json({ success: true, sessions: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Queue Triage / Clear Logs API (Flushes completed and failed BullMQ jobs)
app.post('/api/admin/queues/flush', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  try {
    const { campaignQueue } = require('./src/queues/campaignQueue');
    const { messageQueue } = require('./src/queues/messageQueue');
    
    await campaignQueue.clean(0, 'completed');
    await campaignQueue.clean(0, 'failed');
    await messageQueue.clean(0, 'completed');
    await messageQueue.clean(0, 'failed');
    
    res.status(200).json({ success: true, message: 'BullMQ clusters successfully triaged & logs flushed.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// ADMIN OPERATIONAL CONTROL PLANE
// All routes require SUPER_ADMIN and are fully audited.
// ══════════════════════════════════════════════════════════════════
const ControlPlaneService = require('./src/services/ControlPlaneService');

// Helper to extract operator UUID from request (already hydrated by hydrateProfile)
function getOperatorId(req) {
  return req.profile?.id || 'unknown_operator';
}

// ── Campaign Controls ─────────────────────────────────────────────

app.post('/api/admin/campaigns/:id/pause', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.pauseCampaign(req.params.id, getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/campaigns/:id/resume', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.resumeCampaign(req.params.id, getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/campaigns/:id/cancel', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.cancelCampaign(req.params.id, getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Session Protection Controls ───────────────────────────────────

app.post('/api/admin/sessions/:sessionId/cooldown', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { profileId, reason } = req.body;
  if (!profileId) return res.status(400).json({ success: false, error: 'profileId is required' });
  try {
    const result = await ControlPlaneService.triggerSessionCooldown(req.params.sessionId, profileId, getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Queue Operations ──────────────────────────────────────────────

app.post('/api/admin/queues/drain', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.enableDrainMode(getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/queues/drain/disable', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.disableDrainMode(getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Abuse Mitigation ──────────────────────────────────────────────

app.post('/api/admin/accounts/:profileId/suspend', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { reason } = req.body;
  try {
    const result = await ControlPlaneService.suspendAccount(req.params.profileId, getOperatorId(req), reason || 'Admin action');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/accounts/:profileId/rate-cap', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { reason, capPerHour } = req.body;
  try {
    const result = await ControlPlaneService.applyRateCapOverride(req.params.profileId, getOperatorId(req), reason || 'Admin action', capPerHour || 50);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Infrastructure Incident Controls ─────────────────────────────

app.post('/api/admin/infra/banner', requireAuth, hydrateProfile, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { severity, title, message } = req.body;
  if (!severity || !title || !message) return res.status(400).json({ success: false, error: 'severity, title, and message are required' });
  try {
    const result = await ControlPlaneService.broadcastInfrastructureBanner(getOperatorId(req), severity, title, message);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── Audit Log ────────────────────────────────────────────────────

app.get('/api/admin/audit-log', requireAuth, hydrateProfile, requireRole('ADMIN'), async (req, res) => {
  const limit = parseInt(req.query.limit || '50');
  const page  = parseInt(req.query.page  || '1');
  try {
    const result = await ControlPlaneService.getAuditLog(limit, page);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Global handler for Clerk JWT validation and authorization errors

app.use(handleAuthError);

// ────────────────────────────────────────────────────────────────
// Start Server
// ────────────────────────────────────────────────────────────────

// Bootstrap background worker infrastructure
const bootstrapWorkers = require('./src/workers/bootstrapWorkers');
bootstrapWorkers();

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`✅ PingFlow backend running on port ${PORT}`);
});
