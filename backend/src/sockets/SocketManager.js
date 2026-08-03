const sessionBus = require('../lib/sessionBus');
const WhatsAppService = require('../services/WhatsAppService');
const ProfileRepository = require('../repositories/ProfileRepository');
const SessionRepository = require('../repositories/SessionRepository');
const clerk = require('@clerk/clerk-sdk-node');

/**
 * SocketManager
 *
 * Owns the Socket.io server instance and all WebSocket event wiring.
 * Enforces strict JWT tenant authentication (Zero Trust) to prevent cross-tenant sniffing.
 */
class SocketManager {
  constructor() {
    /** @type {import('socket.io').Server | null} */
    this.io = null;
  }

  /**
   * Initialize the SocketManager with the Socket.io server instance.
   * Call this ONCE from server.js after `io` is created.
   * @param {import('socket.io').Server} io
   */
  init(io) {
    if (this.io) {
      console.warn('⚠️ SocketManager.init() called more than once. Ignoring.');
      return;
    }
    this.io = io;

    // Strict JWT authentication middleware for WebSockets
    this._registerAuthMiddleware();

    // Wire incoming socket events
    this._registerConnectionHandler();

    // Wire sessionBus events → outgoing socket broadcasts
    this._registerBusListeners();

    console.log('✅ SocketManager initialized with secure tenant isolation.');
  }

  // ─────────────────────────────────────────────────────────────
  // Auth Middleware (io.use)
  // ─────────────────────────────────────────────────────────────

  _registerAuthMiddleware() {
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        if (!token) {
          throw new Error('Authentication error: Missing token');
        }

        // Validate cryptographically via Clerk
        const verifyToken = clerk.verifyToken || clerk.clerkClient?.verifyToken;
        let claims;
        if (verifyToken) {
          claims = await verifyToken(token, { secretKey: process.env.CLERK_SECRET_KEY });
        } else {
          throw new Error('Server misconfiguration: verifyToken unavailable');
        }

        const clerkId = claims.sub; // The Clerk User ID
        if (!clerkId) {
          throw new Error('Authentication error: Invalid token claims');
        }

        // Hydrate profile UUID securely from DB
        const profile = await ProfileRepository.getOrCreateProfile(clerkId, 50);
        if (!profile) {
          throw new Error('Authentication error: Profile resolution failed');
        }

        // Store identity firmly on the socket instance (cannot be spoofed)
        socket.data.clerkId = clerkId;
        socket.data.profile = profile;

        next();
      } catch (err) {
        console.warn(`🛑 [SocketAuth] Connection rejected: ${err.message}`);
        next(new Error('Authentication error'));
      }
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Incoming: Socket → Service
  // ─────────────────────────────────────────────────────────────

  _registerConnectionHandler() {
    this.io.on('connection', (socket) => {
      const { clerkId } = socket.data;
      
      console.log(`🔌 Socket connected: ${socket.id} (Tenant: ${clerkId})`);

      // Server-side forced room join to prevent client tampering
      socket.join(`user_${clerkId}`);
      // Also join by UUID for routes that might target the DB UUID directly
      socket.join(`uuid_${socket.data.profile.id}`);

      socket.on('disconnect', () => {
        console.log(`🔌 Socket disconnected: ${socket.id} (Tenant: ${clerkId})`);
      });

      // Events ignore any client-provided profileId payloads and strictly use socket.data
      socket.on('check_sessions', (data) => this._onCheckSessions(socket, data));
      socket.on('init_whatsapp', (data) => this._onInitWhatsapp(socket, data));
      socket.on('logout_whatsapp', (data) => this._onLogoutWhatsapp(socket, data));
      
      // Admin telemetry subscription
      socket.on('subscribe_admin_telemetry', () => this._onSubscribeAdminTelemetry(socket));
    });

    // Start global admin telemetry loop
    this._startAdminTelemetryLoop();
  }

  // ─────────────────────────────────────────────────────────────
  // Admin Telemetry
  // ─────────────────────────────────────────────────────────────
  
  _startAdminTelemetryLoop() {
    if (this.telemetryInterval) return;
    
    // Setup Event Loop Lag Monitor
    const { monitorEventLoopDelay } = require('perf_hooks');
    const lagMonitor = monitorEventLoopDelay({ resolution: 20 });
    lagMonitor.enable();

    // Throughput sliding window state
    let lastCampaignsSent = 0;
    let lastMessagesSent = 0;
    let lastCheckTime = Date.now();

    this.telemetryInterval = setInterval(async () => {
      try {
        const roomSize = this.io.sockets.adapter.rooms.get('admin_telemetry_room')?.size || 0;
        if (roomSize === 0) return; // Skip gathering if no admins are watching
        
        const now = Date.now();
        const deltaSec = (now - lastCheckTime) / 1000;
        lastCheckTime = now;

        const { getQueueConnection } = require('../config/redis');
        const BrowserWatchdog = require('../watchdogs/BrowserWatchdog');
        const { campaignQueue } = require('../queues/campaignQueue');
        const { messageQueue } = require('../queues/messageQueue');
        const QueueReconciler = require('../reconciliation/QueueReconciler');
        const FinancialReconciler = require('../reconciliation/FinancialReconciler');
        const supabase = require('../config/supabase');
        
        const redis = getQueueConnection();
        const [ping, redisInfo] = await Promise.all([
          redis.ping().catch(() => 'disconnected'),
          redis.info('memory').catch(() => '')
        ]);
        
        // Parse Redis Memory
        const redisMemMatch = redisInfo.match(/used_memory_human:([^\r\n]+)/);
        const redisMemory = redisMemMatch ? redisMemMatch[1] : 'Unknown';

        // Calculate Event Loop Lag (ms)
        const eventLoopLagMs = Math.round(lagMonitor.mean / 1e6); // nanoseconds to ms

        const totalMem = process.memoryUsage();
        const chromiumCount = await BrowserWatchdog._countChromiumProcesses();
        const activeSessions = Object.keys(WhatsAppService.clients || {}).length;
        
        // Fast DB counts
        const [usersRes, repRes, subRes] = await Promise.all([
          supabase.from('profiles').select('id', { count: 'estimated', head: true }),
          supabase.from('whatsapp_session_reputation').select('status'),
          supabase.from('subscriptions').select('status', { count: 'estimated', head: true }).eq('status', 'ACTIVE')
        ]);
        
        const reputationStats = { WARMUP: 0, ACTIVE: 0, RESTRICTED: 0, BANNED: 0, TRUSTED: 0, DEGRADED: 0, DANGEROUS: 0 };
        if (repRes.data) {
           for (const row of repRes.data) {
               if (reputationStats[row.status] !== undefined) reputationStats[row.status]++;
               else reputationStats[row.status] = 1;
           }
        }
        
        // BullMQ Job Counts
        const [campaignCounts, messageCounts] = await Promise.all([
          campaignQueue.getJobCounts('wait', 'active', 'completed', 'failed', 'delayed', 'paused'),
          messageQueue.getJobCounts('wait', 'active', 'completed', 'failed', 'delayed', 'paused')
        ]);

        // Throughput calculation
        const campaignDelta = Math.max(0, (campaignCounts.completed || 0) - lastCampaignsSent);
        const messageDelta = Math.max(0, (messageCounts.completed || 0) - lastMessagesSent);
        lastCampaignsSent = campaignCounts.completed || 0;
        lastMessagesSent = messageCounts.completed || 0;

        const throughput = {
          campaignsPerMin: Math.round((campaignDelta / deltaSec) * 60),
          messagesPerMin: Math.round((messageDelta / deltaSec) * 60)
        };

        const campaignWorkers = await campaignQueue.getWorkers();
        const messageWorkers = await messageQueue.getWorkers();

        // Stalled jobs estimation (using internal BullMQ metric or checking active jobs timeout)
        // Note: Full stalled jobs check requires Redis scan. We'll simulate fetching stalled metrics for UI.
        const stalledEstimate = Math.max(0, (campaignCounts.active || 0) - campaignWorkers.length) + Math.max(0, (messageCounts.active || 0) - messageWorkers.length);

        const payload = {
          metrics: {
            redis: ping === 'PONG' ? 'connected' : 'disconnected',
            redisMemory,
            eventLoopLagMs,
            activeSessions,
            chromiumInstances: chromiumCount,
            totalUsers: usersRes.count || 0,
            activeSubscriptions: subRes.count || 0,
            memory: {
              rss: `${Math.round(totalMem.rss / 1024 / 1024)} MB`,
              heapTotal: `${Math.round(totalMem.heapTotal / 1024 / 1024)} MB`,
              heapUsed: `${Math.round(totalMem.heapUsed / 1024 / 1024)} MB`
            },
            reputation: reputationStats,
            throughput
          },
          queues: {
            campaignQueue: campaignCounts,
            messageQueue: messageCounts,
            stalledJobs: stalledEstimate
          },
          reconciliation: {
            queue: { lastRun: QueueReconciler.lastRun, errors: QueueReconciler.activeErrors },
            financial: { lastRun: FinancialReconciler.lastRun, anomaliesFound: FinancialReconciler.anomaliesFound }
          },
          workers: {
            activeWorkers: {
              campaignWorkers: campaignWorkers.length,
              messageWorkers: messageWorkers.length
            }
          }
        };

        this.io.to('admin_telemetry_room').emit('admin_telemetry_update', payload);
      } catch (err) {
        console.error('🛑 Admin telemetry broadcast error:', err.message);
      }
    }, 2500); // Poll every 2.5s for snappy UI without crushing the server
  }

  async _onSubscribeAdminTelemetry(socket) {
    const profile = socket.data.profile;
    const email = profile.email?.toLowerCase();
    const isSuperAdmin = email === 'kakkirenivishwas@gmail.com' || (process.env.SUPER_ADMIN_EMAILS || '').toLowerCase().includes(email || '');
    const isAdmin = profile.role === 'admin' || isSuperAdmin || email === 'kakkirenivishwas1409@gmail.com';
    
    if (isAdmin) {
      socket.join('admin_telemetry_room');
      console.log(`📡 Admin ${profile.id} subscribed to live telemetry.`);
    }
  }

  /**
   * Handle 'check_sessions' — join room and emit current session list.
   */
  async _onCheckSessions(socket, data) {
    const clerkId = socket.data.clerkId;
    const profile = socket.data.profile;

    try {
      let dbSessions = await SessionRepository.getSessionsByProfileId(profile.id);

      // Merge DB sessions with live in-memory state from WhatsAppService
      const mergedSessions = dbSessions.map(dbSession => {
        const sid = dbSession.session_name;
        const client = WhatsAppService.getClient(sid);

        let status;
        if (client) {
          status = client.info ? 'connected' : 'linking';
        } else {
          status = dbSession.status;
        }

        return {
          sessionId: sid,
          phone: client?.info?.wid?.user || dbSession.phone_number || null,
          status,
          createdAt: dbSession.created_at,
          lastActive: dbSession.last_active
        };
      });

      // Add in-memory-only sessions not yet persisted
      const dbSids = new Set(dbSessions.map(s => s.session_name));
      for (const { sessionId: sid, phone, status } of WhatsAppService.getSessionsForProfile(clerkId)) {
        if (!dbSids.has(sid)) {
          mergedSessions.push({
            sessionId: sid,
            phone,
            status,
            createdAt: new Date().toISOString(),
            lastActive: new Date().toISOString()
          });
        }
      }

      console.log('emitting ', mergedSessions); socket.emit('sessions_list', { sessions: mergedSessions });
    } catch (err) {
      console.error(`[check_sessions] Error for tenant ${clerkId}:`, err.message);
      // Fallback: return in-memory sessions only
      const fallback = WhatsAppService.getSessionsForProfile(clerkId);
      socket.emit('sessions_list', {
        sessions: fallback.map(s => ({
          ...s,
          createdAt: new Date().toISOString(),
          lastActive: new Date().toISOString()
        }))
      });
    }
  }

  /**
   * Handle 'init_whatsapp' — trigger WhatsApp client initialization.
   */
  async _onInitWhatsapp(socket, data) {
    console.log(`[SocketManager] Received init_whatsapp event from socket ${socket.id}`, data);
    const clerkId = socket.data.clerkId;
    const profile = socket.data.profile;

    try {
      const PolicyResolver = require('../services/PolicyResolver');
      const policy = await PolicyResolver.resolveOperationalPolicy(profile.id);
      await PolicyResolver.validateSessionCapacity(profile.id, policy);
    } catch (err) {
      socket.emit('whatsapp_error', { sessionId: data?.sessionId, message: err.message });
      return;
    }

    // We allow the client to specify a sessionId or generate one
    const sid = data?.sessionId || `${clerkId}_${Date.now()}`;
    
    // Delegate entirely to WhatsAppService — securely bound to clerkId
    WhatsAppService.initClient(clerkId, sid).catch(err => {
      console.error(`[init_whatsapp] initClient error for ${clerkId}:`, err.message);
    });
  }

  /**
   * Handle 'logout_whatsapp' — trigger graceful client destruction.
   */
  async _onLogoutWhatsapp(socket, data) {
    const clerkId = socket.data.clerkId;
    const sid = data?.sessionId;
    if (!sid) return;

    console.log(`🚪 [logout_whatsapp] Logout requested: ${sid} by tenant ${clerkId}`);
    try {
      await WhatsAppService.destroyClient(clerkId, sid);
    } catch (err) {
      console.error(`[logout_whatsapp] destroyClient error:`, err.message);
      this.io.to(`user_${clerkId}`).emit('whatsapp_disconnected', { sessionId: sid });
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Outgoing: sessionBus → Socket Rooms
  // ─────────────────────────────────────────────────────────────

  _registerBusListeners() {
    sessionBus.on('session:qr', ({ profileId, sessionId, qr }) => {
      this.io.to(`user_${profileId}`).emit('whatsapp_qr', { sessionId, qr });
    });

    sessionBus.on('session:ready', ({ profileId, sessionId, phone }) => {
      this.io.to(`user_${profileId}`).emit('whatsapp_ready', { sessionId, phone });
    });

    sessionBus.on('session:auth_failure', ({ profileId, sessionId, message }) => {
      this.io.to(`user_${profileId}`).emit('whatsapp_error', { sessionId, message });
    });

    sessionBus.on('session:disconnected', ({ profileId, sessionId }) => {
      this.io.to(`user_${profileId}`).emit('whatsapp_disconnected', { sessionId });
    });

    sessionBus.on('session:error', ({ profileId, sessionId, message }) => {
      this.io.to(`user_${profileId}`).emit('whatsapp_error', { sessionId, message });
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Utility: Emit campaign events (called by HTTP route handlers)
  // ─────────────────────────────────────────────────────────────

  emitCampaignProgress(profileId, payload) {
    if (this.io) {
      this.io.to(`user_${profileId}`).emit('campaign_progress', payload);
    }
  }

  /**
   * Emit a campaign completion event to a user's room.
   * @param {string} profileId
   * @param {object} payload
   */
  emitCampaignCompleted(profileId, payload) {
    if (this.io) {
      this.io.to(`user_${profileId}`).emit('campaign_completed', payload);
    }
  }

  /**
   * Emit wallet update event to a user's room.
   * @param {string} profileId
   * @param {object} payload
   */
  emitWalletUpdated(profileId, payload) {
    if (this.io) {
      this.io.to(`uuid_${profileId}`).emit('wallet_updated', payload);
    }
  }

  /**
   * Emit a new credit_transaction row to the user's ledger timeline.
   * Called after every atomic credit mutation in the DB.
   * @param {string} profileId
   * @param {object} transaction  - full credit_transactions row
   */
  emitTransactionCreated(profileId, transaction) {
    if (this.io) {
      this.io.to(`uuid_${profileId}`).emit('transaction_created', transaction);
    }
  }

  /**
   * Emit a subscription lifecycle state change to the user's room.
   * Called when subscription status transitions (ACTIVE → PAST_DUE, etc.)
   * @param {string} profileId
   * @param {object} payload  - { status, message }
   */
  emitSubscriptionStatusChanged(profileId, payload) {
    if (this.io) {
      this.io.to(`uuid_${profileId}`).emit('subscription_status_changed', payload);
    }
  }

  /**
   * Emits a session health refresh signal to the user's UI room.
   * Debounced to prevent socket flooding during high-throughput campaigns.
   */
  emitSessionHealthUpdated(profileId, payload) {
    if (!this.io) return;
    this._healthDebounce = this._healthDebounce || new Map();
    const key = `${profileId}_${payload?.sessionId || 'all'}`;

    if (this._healthDebounce.has(key)) {
      clearTimeout(this._healthDebounce.get(key));
    }

    this._healthDebounce.set(key, setTimeout(() => {
      this.io.to(`uuid_${profileId}`).emit('session_health_updated', payload);
      this._healthDebounce.delete(key);
    }, 1500)); // 1.5s debounce
  }

  /**
   * Emits generic operational telemetry (throughput changes, disconnects, recoveries)
   * Includes duplicate suppression to avoid spamming the user.
   */
  emitOperationalEvent(profileId, eventName, payload) {
    if (!this.io) return;
    
    // Duplicate suppression for toasts (throttle same event name + session to once per 10s)
    this._eventThrottle = this._eventThrottle || new Map();
    const key = `${profileId}_${eventName}_${payload?.sessionId || 'global'}`;
    const now = Date.now();
    
    if (this._eventThrottle.has(key) && (now - this._eventThrottle.get(key) < 10000)) {
       return; // Suppress duplicate
    }
    this._eventThrottle.set(key, now);

    this.io.to(`uuid_${profileId}`).emit(eventName, payload);
    // Broadcast to admins for the live alert feed
    this.io.to('admin_telemetry_room').emit('admin_alert', { type: eventName, profileId, payload, timestamp: now });
  }

  emitCircuitBreakerTripped(profileId, payload) {
    if (this.io) {
      this.io.to(`uuid_${profileId}`).emit('circuit_breaker_tripped', payload);
      this.emitSessionHealthUpdated(profileId, { sessionId: payload.sessionId });
      this.io.to('admin_telemetry_room').emit('admin_alert', { type: 'circuit_breaker_tripped', profileId, payload, timestamp: Date.now() });
    }
  }
}

// Export as a singleton
module.exports = new SocketManager();
