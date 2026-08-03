'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';
import {
  CheckCircle2, AlertTriangle, XCircle, Clock, Zap, Shield,
  Server, Activity, RefreshCw, Loader2, Lock, ChevronRight,
  Calendar, CreditCard, Cpu, Layers, ArrowUpRight, Ban
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

type SubStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED' | 'SUSPENDED';
type PlanTier = 'STARTER' | 'SCALE' | 'GROWTH' | 'ENTERPRISE';

interface Subscription {
  id: string;
  plan_tier: PlanTier;
  status: SubStatus;
  current_period_start: string | null;
  current_period_end: string | null;
  razorpay_subscription_id: string | null;
  updated_at: string;
}

interface Policy {
  tier: PlanTier;
  status: SubStatus;
  maxSessions: number;
  maxActiveCampaigns: number;
  queuePriority: number;
  watermarkEnforced: boolean;
  concurrencyLimit: number;
}

interface GracePeriod {
  endsAt: string;
  hoursLeft: number;
}

interface SubscriptionData {
  subscription: Subscription | null;
  policy: Policy;
  gracePeriod: GracePeriod | null;
}

// ─── Static plan definitions ─────────────────────────────────────────────────

const PLAN_META: Record<PlanTier, {
  label: string; color: string; border: string; bg: string;
  price: string; description: string;
}> = {
  STARTER: {
    label: 'Starter',
    color: 'text-gray-600',
    border: 'border-gray-200',
    bg: 'bg-gray-50',
    price: 'Free',
    description: 'Single number, watermarked, limited throughput.'
  },
  SCALE: {
    label: 'Scale',
    color: 'text-primary-700',
    border: 'border-primary-200',
    bg: 'bg-primary-50',
    price: '₹2,499 / mo',
    description: 'Multi-session, priority queue, warmup engine active.'
  },
  GROWTH: {
    label: 'Growth',
    color: 'text-success-700',
    border: 'border-success-200',
    bg: 'bg-success-50',
    price: '₹7,999 / mo',
    description: 'Unlimited campaigns, circuit breakers, load balancing.'
  },
  ENTERPRISE: {
    label: 'Enterprise',
    color: 'text-violet-700',
    border: 'border-violet-200',
    bg: 'bg-violet-50',
    price: 'Custom',
    description: 'Dedicated infrastructure, SLA, GST invoicing.'
  },
};

// ─── Status Config ────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<SubStatus, {
  label: string; icon: React.ReactNode;
  bar: string; text: string; bg: string; border: string;
  headline: string; detail: string;
}> = {
  TRIAL: {
    label: 'Trial',
    icon: <Clock className="w-4 h-4" />,
    bar: 'bg-primary-500', text: 'text-primary-700', bg: 'bg-primary-50', border: 'border-primary-200',
    headline: 'You are on the free Starter plan.',
    detail: 'Campaigns are active. Upgrade anytime to unlock higher throughput.',
  },
  ACTIVE: {
    label: 'Active',
    icon: <CheckCircle2 className="w-4 h-4" />,
    bar: 'bg-success-500', text: 'text-success-700', bg: 'bg-success-50', border: 'border-success-200',
    headline: 'Subscription is active.',
    detail: 'All workers running. Credits renewing automatically.',
  },
  PAST_DUE: {
    label: 'Past Due',
    icon: <AlertTriangle className="w-4 h-4" />,
    bar: 'bg-warning-500', text: 'text-warning-700', bg: 'bg-warning-50', border: 'border-warning-200',
    headline: 'Payment failed — grace period active.',
    detail: 'Campaigns are still running. Workers will pause when the grace period expires. No data is lost.',
  },
  CANCELLED: {
    label: 'Cancelled',
    icon: <XCircle className="w-4 h-4" />,
    bar: 'bg-gray-400', text: 'text-gray-600', bg: 'bg-gray-50', border: 'border-gray-200',
    headline: 'Subscription cancelled.',
    detail: 'Plan reverts to Starter at period end. Credits are preserved until expiry.',
  },
  EXPIRED: {
    label: 'Expired',
    icon: <XCircle className="w-4 h-4" />,
    bar: 'bg-danger-500', text: 'text-danger-700', bg: 'bg-danger-50', border: 'border-danger-200',
    headline: 'Subscription has expired.',
    detail: 'Access reverted to Starter plan. Topup credits are preserved.',
  },
  SUSPENDED: {
    label: 'Suspended',
    icon: <Ban className="w-4 h-4" />,
    bar: 'bg-danger-500', text: 'text-danger-700', bg: 'bg-danger-50', border: 'border-danger-200',
    headline: 'Account suspended — workers halted.',
    detail: 'Active campaigns are paused. Session data is intact. Restore by updating your payment method.',
  },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 1000 / 60 / 60 / 24));
}

function queuePriorityLabel(p: number): string {
  if (p <= 1)  return 'Ultra Fast  (P1)';
  if (p <= 5)  return 'High  (P5)';
  if (p <= 10) return 'Standard  (P10)';
  return `Low  (P${p})`;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function StatCell({ label, value, icon, accent = false }: {
  label: string; value: React.ReactNode; icon: React.ReactNode; accent?: boolean;
}) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-start gap-3">
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 ${accent ? 'bg-primary-50 border-primary-200 text-primary-600' : 'bg-gray-100 border-gray-200 text-gray-500'}`}>
        {icon}
      </div>
      <div>
        <p className="text-xs text-gray-500 font-medium font-sans mb-0.5">{label}</p>
        <p className="text-sm font-semibold text-gray-900">{value}</p>
      </div>
    </div>
  );
}

function StatusBanner({ status, gracePeriod }: { status: SubStatus; gracePeriod: GracePeriod | null }) {
  const cfg = STATUS_CONFIG[status];
  return (
    <div className={`rounded-xl border ${cfg.bg} ${cfg.border} p-5 mb-6`}>
      <div className="flex items-center gap-2 mb-1">
        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.text}`}>
          {cfg.icon}
          {cfg.label}
        </span>
        {status === 'PAST_DUE' && gracePeriod && (
          <span className="ml-auto text-warning-700 text-xs font-semibold">
            {gracePeriod.hoursLeft}h remaining
          </span>
        )}
      </div>
      <p className="text-gray-900 text-sm font-semibold mt-2">{cfg.headline}</p>
      <p className="text-gray-600 text-xs mt-1 font-sans">{cfg.detail}</p>

      {/* Grace period countdown bar */}
      {status === 'PAST_DUE' && gracePeriod && (
        <div className="mt-4">
          <div className="flex justify-between text-xs text-gray-500 font-medium mb-1">
            <span>Grace period countdown</span>
            <span>{gracePeriod.hoursLeft} / 72 hours left</span>
          </div>
          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-warning-500 rounded-full transition-all"
              style={{ width: `${Math.min(100, (gracePeriod.hoursLeft / 72) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Recovery actions */}
      {(status === 'PAST_DUE' || status === 'SUSPENDED' || status === 'EXPIRED') && (
        <div className="mt-4 flex gap-2 flex-wrap">
          <button className="flex items-center gap-1.5 px-4 py-2 bg-warning-50 border border-warning-200 text-warning-700 rounded-lg text-xs font-medium hover:bg-warning-100 transition-colors">
            <RefreshCw className="w-3.5 h-3.5" /> Retry payment
          </button>
          <button className="flex items-center gap-1.5 px-4 py-2 bg-white border border-gray-300 text-gray-600 rounded-lg text-xs font-medium hover:text-gray-900 hover:border-gray-400 transition-colors">
            <CreditCard className="w-3.5 h-3.5" /> Update method
          </button>
        </div>
      )}

      {/* Suspension explanation */}
      {status === 'SUSPENDED' && (
        <div className="mt-4 flex items-start gap-2 p-3 bg-danger-50 border border-danger-200 rounded-xl">
          <Shield className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" />
          <div className="text-xs font-sans text-gray-600">
            <strong className="text-danger-700 font-semibold">Worker halt protocol</strong>
            <p className="mt-0.5">Active campaigns are paused at their last checkpoint. Session data and contact progress is fully preserved. Campaigns will resume automatically after payment recovery with no data loss.</p>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SubscriptionPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();

  const [data, setData] = useState<SubscriptionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveEvent, setLiveEvent] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const fetchSubscription = useCallback(async () => {
    if (!user) return;
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/billing/subscription', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (json.success) setData(json);
    } catch (err) {
      console.error('[Subscription] fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, [user, getToken]);

  useEffect(() => { fetchSubscription(); }, [fetchSubscription]);

  // WebSocket: listen for subscription lifecycle events
  useEffect(() => {
    if (!user) return;
    let socket: Socket;

    const init = async () => {
      const token = await getToken();
      if (!token) return;

      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token }, reconnection: true,
      });
      socketRef.current = socket;

      socket.on('subscription_status_changed', (payload: { status: SubStatus; message: string }) => {
        setLiveEvent(payload.message || `Subscription → ${payload.status}`);
        setTimeout(() => setLiveEvent(null), 5000);
        fetchSubscription(); // Re-sync state
      });

      socket.on('wallet_updated', (payload: any) => {
        if (payload.event === 'subscription_renewed') {
          setLiveEvent('Monthly quota renewed');
          setTimeout(() => setLiveEvent(null), 5000);
          fetchSubscription();
        }
      });
    };

    init();
    return () => { socket?.disconnect(); };
  }, [user, getToken, fetchSubscription]);

  if (!isLoaded || loading) {
    return (
      <div className="p-8 h-screen flex flex-col items-center justify-center bg-white">
        <Loader2 className="w-7 h-7 text-primary-600 animate-spin mb-3" />
        <span className="text-sm text-gray-500 font-sans">Loading subscription…</span>
      </div>
    );
  }

  if (!user) return null;

  const sub = data?.subscription ?? null;
  const policy = data?.policy;
  const gracePeriod = data?.gracePeriod ?? null;
  const status: SubStatus = (sub?.status ?? policy?.status ?? 'TRIAL') as SubStatus;
  const tier: PlanTier = (sub?.plan_tier ?? policy?.tier ?? 'STARTER') as PlanTier;
  const planMeta = PLAN_META[tier];
  const statusCfg = STATUS_CONFIG[status];
  const renewalDays = daysUntil(sub?.current_period_end ?? null);

  return (
    <main className="p-8 max-w-5xl mx-auto text-gray-900 select-none">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-8 border-b border-gray-200 pb-7">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.bar}`} />
            <span className="text-xs text-gray-500 font-sans">
              Subscription management
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Subscription &amp; Plan</h1>
          <p className="text-gray-500 text-sm mt-0.5">Operational capacity, billing status, and infrastructure limits.</p>
        </div>
        <button
          onClick={fetchSubscription}
          className="flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-600 hover:text-gray-900 hover:border-gray-400 transition-colors bg-white"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* ── Live event flash ─────────────────────────────────────────── */}
      {liveEvent && (
        <div className="mb-6 flex items-center gap-2 px-4 py-2.5 bg-primary-50 border border-primary-200 rounded-xl text-primary-700 text-sm font-medium animate-pulse">
          <Activity className="w-3.5 h-3.5" />
          Subscription event · {liveEvent}
        </div>
      )}

      {/* ── Status Banner ───────────────────────────────────────────── */}
      <StatusBanner status={status} gracePeriod={gracePeriod} />

      {/* ── Plan Card ───────────────────────────────────────────────── */}
      <div className={`rounded-xl border ${planMeta.border} ${planMeta.bg} p-6 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6`}>
        <div className="flex items-center gap-4">
          <div className={`w-12 h-12 rounded-xl border ${planMeta.border} flex items-center justify-center text-lg font-bold ${planMeta.color}`}>
            {tier[0]}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className={`text-lg font-semibold ${planMeta.color}`}>{planMeta.label}</h2>
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${statusCfg.bg} ${statusCfg.border} border ${statusCfg.text}`}>
                {statusCfg.label}
              </span>
            </div>
            <p className="text-gray-500 text-xs mt-0.5 font-sans">{planMeta.description}</p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className={`text-2xl font-bold font-mono ${planMeta.color}`}>{planMeta.price}</p>
          {sub?.current_period_end && (
            <p className="text-xs text-gray-500 mt-1 font-sans">
              Renews {fmtDate(sub.current_period_end)}
              {renewalDays !== null && renewalDays <= 7 && (
                <span className="text-warning-600 ml-1 font-medium">({renewalDays}d)</span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* ── Billing Cycle ───────────────────────────────────────────── */}
      {sub && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-6">
          <StatCell label="Period start" value={fmtDate(sub.current_period_start)} icon={<Calendar className="w-4 h-4" />} />
          <StatCell label="Period end" value={fmtDate(sub.current_period_end)} icon={<Calendar className="w-4 h-4" />} />
          <StatCell label="Days remaining" value={renewalDays !== null ? `${renewalDays} days` : '—'} icon={<Clock className="w-4 h-4" />} accent={renewalDays !== null && renewalDays <= 7} />
        </div>
      )}

      {/* ── Operational Capacity ────────────────────────────────────── */}
      {policy && (
        <>
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-3.5 h-3.5 text-gray-400" />
            <span className="text-xs text-gray-500 font-medium font-sans">Operational capacity</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-8">
            <StatCell
              label="WhatsApp sessions"
              value={`${policy.maxSessions === 99 ? '∞' : policy.maxSessions} max`}
              icon={<Server className="w-4 h-4" />}
              accent={policy.maxSessions > 1}
            />
            <StatCell
              label="Active campaigns"
              value={`${policy.maxActiveCampaigns === 99 ? '∞' : policy.maxActiveCampaigns} max`}
              icon={<Activity className="w-4 h-4" />}
              accent={policy.maxActiveCampaigns > 1}
            />
            <StatCell
              label="Queue priority"
              value={queuePriorityLabel(policy.queuePriority)}
              icon={<Zap className="w-4 h-4" />}
              accent={policy.queuePriority <= 5}
            />
            <StatCell
              label="Worker concurrency"
              value={`${policy.concurrencyLimit} threads`}
              icon={<Cpu className="w-4 h-4" />}
              accent={policy.concurrencyLimit > 10}
            />
            <StatCell
              label="PingFlow watermark"
              value={policy.watermarkEnforced ? 'Enforced' : 'Disabled'}
              icon={<Shield className="w-4 h-4" />}
              accent={!policy.watermarkEnforced}
            />
            <StatCell
              label="Warmup engine"
              value={tier === 'STARTER' ? 'Restricted' : 'Active'}
              icon={<Lock className="w-4 h-4" />}
              accent={tier !== 'STARTER'}
            />
          </div>
        </>
      )}

      {/* ── Upgrade CTA ─────────────────────────────────────────────── */}
      {tier === 'STARTER' && (
        <div className="bg-primary-50 border border-primary-200 rounded-xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-gray-500 font-medium font-sans mb-1">Scale your operations</p>
            <p className="text-gray-900 font-semibold text-base">Ready to scale your operations?</p>
            <p className="text-gray-500 text-xs mt-0.5 font-sans">Unlock multi-session load balancing, circuit breakers, and 10,000+ monthly credits.</p>
          </div>
          <a
            href="/dashboard/buy-credits"
            className="flex items-center gap-2 px-5 py-2.5 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors whitespace-nowrap shrink-0"
          >
            Upgrade plan <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* ── Razorpay Ref ─────────────────────────────────────────────── */}
      {sub?.razorpay_subscription_id && (
        <div className="mt-6 flex items-center gap-3 p-3 border border-gray-200 rounded-xl bg-gray-50">
          <CreditCard className="w-4 h-4 text-gray-400 shrink-0" />
          <div>
            <p className="text-xs text-gray-500 font-medium font-sans">Razorpay subscription ID</p>
            <p className="text-xs font-mono text-gray-600 mt-0.5">{sub.razorpay_subscription_id}</p>
          </div>
        </div>
      )}

      {/* ── Footer ─────────────────────────────────────────────────── */}
      <div className="mt-8 border-t border-gray-200 pt-5 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-gray-400 font-sans">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5"><Shield className="w-3.5 h-3.5" /> Atomic billing</span>
          <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Data preserved on suspension</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-success-500 animate-pulse" />
          <span>Billing sync: <span className="text-success-600 font-medium">Live</span></span>
        </div>
      </div>
    </main>
  );
}
