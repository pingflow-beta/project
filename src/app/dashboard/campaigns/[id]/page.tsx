'use client';

/**
 * Campaign Execution Realtime View
 *
 * A live, WebSocket-driven operational view for monitoring a running campaign.
 * Shows state machine transitions, message throughput, warmup pacing,
 * circuit breaker status, queue depth, and per-contact delivery status.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';
import {
  Activity, Zap, Shield, Clock, CheckCircle2, AlertTriangle,
  XCircle, Loader2, Pause, Play, RefreshCw, ArrowLeft,
  Server, TrendingUp, Lock, ChevronRight, Ban
} from 'lucide-react';
import Link from 'next/link';

// ─── Types ───────────────────────────────────────────────────────────────────

type CampaignStatus =
  | 'queued' | 'running' | 'paused' | 'completed'
  | 'partially_completed' | 'failed' | 'cancelled';

interface CampaignDetails {
  id: string;
  name: string;
  status: CampaignStatus;
  total_contacts: number;
  sent_count: number;
  failed_count: number;
  credits_reserved: number;
  credits_refunded: number;
  created_at: string;
  message_body: string;
}

interface TelemetryEvent {
  id: string;
  timestamp: string;
  type: 'info' | 'warning' | 'danger' | 'success' | 'operational';
  message: string;
}

// ─── State Machine Config ─────────────────────────────────────────────────────

const STATUS_CONFIG: Record<CampaignStatus, {
  label: string; icon: React.ReactNode;
  color: string; bg: string; border: string;
  pulse: boolean; description: string;
}> = {
  queued: {
    label: 'Queued',
    icon: <Clock className="w-4 h-4" />,
    color: 'text-primary-700', bg: 'bg-primary-50', border: 'border-primary-200',
    pulse: true,
    description: 'Campaign is waiting in BullMQ queue for a worker slot.'
  },
  running: {
    label: 'Processing',
    icon: <Activity className="w-4 h-4" />,
    color: 'text-success-700', bg: 'bg-success-50', border: 'border-success-200',
    pulse: true,
    description: 'Workers are actively dispatching messages.'
  },
  paused: {
    label: 'Paused',
    icon: <Pause className="w-4 h-4" />,
    color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200',
    pulse: false,
    description: 'Campaign paused. Warmup limit reached, circuit breaker tripped, or manual pause.'
  },
  completed: {
    label: 'Completed',
    icon: <CheckCircle2 className="w-4 h-4" />,
    color: 'text-success-700', bg: 'bg-success-50', border: 'border-success-200',
    pulse: false,
    description: 'All messages dispatched successfully.'
  },
  partially_completed: {
    label: 'Partially completed',
    icon: <AlertTriangle className="w-4 h-4" />,
    color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200',
    pulse: false,
    description: 'Some messages delivered. Remaining may have failed or were refunded.'
  },
  failed: {
    label: 'Failed',
    icon: <XCircle className="w-4 h-4" />,
    color: 'text-danger-700', bg: 'bg-danger-50', border: 'border-danger-200',
    pulse: false,
    description: 'Campaign failed. Credits for undelivered messages have been refunded.'
  },
  cancelled: {
    label: 'Cancelled',
    icon: <Ban className="w-4 h-4" />,
    color: 'text-gray-600', bg: 'bg-gray-100', border: 'border-gray-200',
    pulse: false,
    description: 'Partially executed because it was manually stopped by the user.'
  },
};

// ─── Progress Bar ─────────────────────────────────────────────────────────────

function ProgressRing({ sent, failed, total }: { sent: number; failed: number; total: number }) {
  const sentPct = total > 0 ? (sent / total) * 100 : 0;
  const failedPct = total > 0 ? (failed / total) * 100 : 0;
  const pendingPct = Math.max(0, 100 - sentPct - failedPct);

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-6">
      <div className="flex items-center gap-2 mb-4">
        <TrendingUp className="w-3.5 h-3.5 text-gray-400" />
        <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Execution progress</span>
      </div>

      {/* Stacked Progress Bar */}
      <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden flex mb-4">
        <div
          className="h-full bg-success-500 transition-all duration-500 ease-out"
          style={{ width: `${sentPct}%` }}
        />
        <div
          className="h-full bg-danger-400 transition-all duration-500 ease-out"
          style={{ width: `${failedPct}%` }}
        />
        <div
          className="h-full bg-gray-200 transition-all duration-500 ease-out"
          style={{ width: `${pendingPct}%` }}
        />
      </div>

      {/* Legend */}
      <div className="grid grid-cols-3 gap-4 text-center">
        <div>
          <div className="text-xl font-semibold text-success-600 font-sans">{sent.toLocaleString()}</div>
          <div className="text-xs uppercase tracking-wide text-gray-500 mt-0.5">Sent</div>
        </div>
        <div>
          <div className="text-xl font-semibold text-danger-600 font-sans">{failed.toLocaleString()}</div>
          <div className="text-xs uppercase tracking-wide text-gray-500 mt-0.5">Failed</div>
        </div>
        <div>
          <div className="text-xl font-semibold text-gray-500 font-sans">{(total - sent - failed).toLocaleString()}</div>
          <div className="text-xs uppercase tracking-wide text-gray-500 mt-0.5">Pending</div>
        </div>
      </div>

      {/* Rate */}
      {total > 0 && (
        <div className="mt-4 pt-4 border-t border-gray-100 flex justify-between items-center text-xs text-gray-500">
          <span>Delivery rate</span>
          <span className={`font-semibold ${sentPct >= 80 ? 'text-success-600' : sentPct >= 50 ? 'text-amber-600' : 'text-danger-600'}`}>
            {Math.round(sentPct)}%
          </span>
        </div>
      )}
    </div>
  );
}

// ─── Telemetry Event Row ──────────────────────────────────────────────────────

const EVENT_ICONS: Record<string, React.ReactNode> = {
  info:        <Activity className="w-3.5 h-3.5" />,
  success:     <CheckCircle2 className="w-3.5 h-3.5" />,
  warning:     <AlertTriangle className="w-3.5 h-3.5" />,
  danger:      <Shield className="w-3.5 h-3.5" />,
  operational: <Zap className="w-3.5 h-3.5" />,
};
const EVENT_COLORS: Record<string, string> = {
  info:        'text-primary-600',
  success:     'text-success-600',
  warning:     'text-amber-600',
  danger:      'text-danger-600',
  operational: 'text-violet-600',
};

function TelemetryEventRow({ event }: { event: TelemetryEvent }) {
  return (
    <div className="flex items-start gap-3 px-5 py-3 border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <span className={`mt-0.5 shrink-0 ${EVENT_COLORS[event.type]}`}>{EVENT_ICONS[event.type]}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-700 font-sans leading-snug">{event.message}</p>
      </div>
      <span className="text-xs text-gray-400 font-sans shrink-0 mt-0.5">
        {new Date(event.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
      </span>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function CampaignExecutionPage() {
  const { id: campaignId } = useParams() as { id: string };
  const { getToken } = useAuth();

  const [campaign, setCampaign] = useState<CampaignDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const eventsEndRef = useRef<HTMLDivElement>(null);

  const pushEvent = useCallback((type: TelemetryEvent['type'], message: string) => {
    setEvents(prev => [{
      id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
      timestamp: new Date().toISOString(),
      type,
      message
    }, ...prev.slice(0, 49)]);
  }, []);

  const fetchCampaign = useCallback(async () => {
    if (!campaignId) return;
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/campaigns/details/${campaignId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.id) setCampaign(data);
    } catch (err) {
      console.error('[CampaignExecution] fetch failed:', err);
    } finally {
      setLoading(false);
    }
  }, [campaignId, getToken]);

  useEffect(() => { fetchCampaign(); }, [fetchCampaign]);

  // WebSocket: live campaign telemetry
  useEffect(() => {
    if (!campaignId) return;
    let socket: Socket;

    const init = async () => {
      const token = await getToken();
      if (!token) return;

      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token },
        reconnection: true,
      });
      socketRef.current = socket;

      // Subscribe to this campaign's telemetry room
      socket.emit('subscribe_campaign', { campaignId });

      socket.on('campaign_progress', (payload: {
        campaignId: string;
        sentCount: number;
        failedCount: number;
        status: CampaignStatus;
      }) => {
        if (payload.campaignId !== campaignId) return;
        setCampaign(prev => prev ? {
          ...prev,
          sent_count: payload.sentCount,
          failed_count: payload.failedCount,
          status: payload.status,
        } : prev);
      });

      socket.on('campaign_event', (payload: {
        campaignId: string;
        type: TelemetryEvent['type'];
        message: string;
      }) => {
        if (payload.campaignId !== campaignId) return;
        pushEvent(payload.type, payload.message);
      });

      socket.on('campaign_completed', (payload: any) => {
        if (payload.campaignId !== campaignId) return;
        setCampaign(prev => prev ? { ...prev, status: 'completed' } : prev);
        pushEvent('success', `Campaign completed — ${payload.sent} sent, ${payload.failed} failed.`);
      });

      socket.on('warmup_throttle_activated', (payload: any) => {
        pushEvent('operational', `Warmup protection active (Day ${payload.day}): daily limit set to ${payload.dailyLimit} messages to protect number reputation.`);
      });

      socket.on('warmup_limit_reached', (payload: any) => {
        pushEvent('warning', `Daily warmup limit reached: ${payload.sent}/${payload.limit} messages sent. Campaign paused until tomorrow. This is expected during warmup — your number is being protected.`);
        setCampaign(prev => prev ? { ...prev, status: 'paused' } : prev);
      });

      socket.on('circuit_breaker_tripped', (payload: any) => {
        pushEvent('danger', `Circuit breaker tripped on session ${payload.sessionId?.slice(0, 8)} — ${Math.round(payload.failureRate * 100)}% failure rate. Campaign paused to protect your number from a ban.`);
        setCampaign(prev => prev ? { ...prev, status: 'paused' } : prev);
      });
    };

    init();
    return () => { socket?.disconnect(); };
  }, [campaignId, getToken, pushEvent]);

  const handleCancel = async () => {
    if (!campaign || cancelling) return;
    setCancelling(true);
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/campaign/${campaignId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setCampaign(prev => prev ? { ...prev, status: 'cancelled' } : prev);
        pushEvent('warning', 'Cancellation signal sent. Campaign will stop after current message. Credits will be refunded.');
      }
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return (
    <div className="p-8 h-screen flex flex-col items-center justify-center bg-white">
      <Loader2 className="w-6 h-6 text-primary-600 animate-spin mb-3" />
      <span className="text-sm text-gray-500">Loading campaign...</span>
    </div>
  );

  if (!campaign) return (
    <div className="p-8 text-gray-500 text-sm">Campaign not found.</div>
  );

  const statusCfg = STATUS_CONFIG[campaign.status] || STATUS_CONFIG.queued;
  const isActive = campaign.status === 'running' || campaign.status === 'queued';
  const successPct = campaign.total_contacts > 0
    ? Math.round((campaign.sent_count / campaign.total_contacts) * 100)
    : 0;

  return (
    <main className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">

      {/* ── Back + Header ─────────────────────────────────────────── */}
      <div className="flex items-start gap-4 mb-8 border-b border-gray-200 pb-7">
        <Link href="/dashboard/campaigns" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mt-1 shrink-0 transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to campaigns
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-xs uppercase tracking-wide text-gray-400">Campaign details</span>
            <ChevronRight className="w-3 h-3 text-gray-300" />
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${statusCfg.bg} ${statusCfg.border} ${statusCfg.color}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.color.replace('text-', 'bg-')} ${statusCfg.pulse ? 'animate-pulse' : ''}`} />
              {statusCfg.label}
            </span>
          </div>
          <h1 className="text-xl font-semibold text-gray-900 truncate">{campaign.name}</h1>
          <p className="text-gray-500 text-sm mt-0.5">{statusCfg.description}</p>
        </div>

        {/* Cancel Button */}
        {isActive && (
          <button
            onClick={handleCancel}
            disabled={cancelling}
            className="flex items-center gap-2 px-4 py-2 bg-white text-danger-600 border border-danger-300 hover:bg-danger-50 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 shrink-0"
          >
            {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
            Cancel
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── Left: Progress + Stats ─────────────────────────────── */}
        <div className="lg:col-span-1 flex flex-col gap-4">

          {/* Progress Ring */}
          <ProgressRing
            sent={campaign.sent_count}
            failed={campaign.failed_count}
            total={campaign.total_contacts}
          />

          {/* Credit Ledger */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
            <div className="flex items-center gap-2 mb-4">
              <Lock className="w-3.5 h-3.5 text-gray-400" />
              <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Credit ledger</span>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Reserved</span>
                <span className="text-amber-600 font-semibold">{campaign.credits_reserved} CR</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-600">Consumed</span>
                <span className="text-danger-600 font-semibold">{campaign.sent_count} CR</span>
              </div>
              <div className="flex justify-between items-center border-t border-gray-100 pt-3">
                <span className="text-gray-600">Refunded</span>
                <span className="text-success-600 font-semibold">{campaign.credits_refunded || 0} CR</span>
              </div>
            </div>
          </div>

          {/* Queue Info */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
            <div className="flex items-center gap-2 mb-4">
              <Server className="w-3.5 h-3.5 text-gray-400" />
              <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Queue context</span>
            </div>
            <div className="space-y-2 text-sm text-gray-500">
              <div className="flex justify-between">
                <span>Campaign ID</span>
                <span className="text-gray-700">{campaign.id.slice(0, 8)}…</span>
              </div>
              <div className="flex justify-between">
                <span>Started</span>
                <span className="text-gray-700">{new Date(campaign.created_at).toLocaleDateString('en-IN')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Right: Live Telemetry Log ──────────────────────────── */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden h-full flex flex-col">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 bg-gray-50">
              <div className="flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-success-500 animate-pulse" />
                <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Operational event stream</span>
              </div>
              <button onClick={fetchCampaign} className="text-xs text-gray-500 hover:text-gray-700 flex items-center gap-1 transition-colors">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>

            {events.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-gray-400 p-12">
                <Zap className="w-8 h-8 opacity-30" />
                <p className="text-sm font-medium text-gray-500">Awaiting events</p>
                <p className="text-sm text-gray-400 text-center">
                  Operational events appear here in realtime as the campaign executes — warmup throttles, circuit breaker triggers, message confirmations.
                </p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto max-h-[500px]" ref={eventsEndRef}>
                {events.map(evt => (
                  <TelemetryEventRow key={evt.id} event={evt} />
                ))}
              </div>
            )}

            {/* Footer */}
            <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-400">
              <span className="flex items-center gap-1.5">
                <Shield className="w-3 h-3" />
                Live monitoring
              </span>
              <span>{events.length} events</span>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
