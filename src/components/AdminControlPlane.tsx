'use client';

/**
 * AdminControlPlane
 *
 * Operational intervention surface for SUPER_ADMIN.
 *
 * Architecture: "Quiet unless Critical"
 *   - Dangerous actions require explicit confirmation dialogs.
 *   - All actions show realtime feedback via WebSocket admin_action_feedback events.
 *   - Audit log is displayed in an immutable timeline.
 *
 * This component is designed for incident triage speed, not chart aesthetics.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@clerk/nextjs';
import { LegalConsentModal } from './LegalConsentModal';
import {
  AlertTriangle, Shield, Pause, Play, X, Zap,
  Lock, Radio, FileText, ChevronRight, Loader2,
  CheckCircle2, AlertCircle, Wifi, ServerCrash,
  Megaphone, Ban, Gauge, RefreshCw
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';

// ─── Types ────────────────────────────────────────────────────────

interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  severity: 'warning' | 'danger';
  onConfirm: () => void;
  requireReason?: boolean;
}

interface ActionFeedback {
  phase: 'started' | 'completed' | 'failed' | 'reverted';
  actionType: string;
  targetId: string;
  timestamp: number;
  message?: string;
  error?: string;
}

interface AuditEntry {
  id: string;
  operator_id: string;
  action_type: string;
  target_type: string;
  target_id: string;
  reason: string;
  outcome: string;
  meta: Record<string, any>;
  created_at: string;
}

// ─── Severity / Action Styling ────────────────────────────────────

const PHASE_STYLES = {
  started:   'text-primary-700 border-primary-200 bg-primary-50',
  completed: 'text-success-700 border-success-200 bg-success-50',
  failed:    'text-danger-700 border-danger-200 bg-danger-50',
  reverted:  'text-warning-700 border-warning-200 bg-warning-50',
};

const OUTCOME_DOT: Record<string, string> = {
  started:   'bg-primary-500 animate-pulse',
  completed: 'bg-success-500',
  failed:    'bg-danger-500',
};

// ─── Confirmation Dialog ──────────────────────────────────────────

function ConfirmDialog({
  state, onCancel, onSubmit
}: {
  state: ConfirmState;
  onCancel: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  if (!state.open) return null;

  const isDanger = state.severity === 'danger';

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl p-6 shadow-xl">
        <div className="flex items-start gap-3 mb-4">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
            isDanger ? 'bg-danger-50' : 'bg-warning-50'
          }`}>
            <AlertTriangle className={`w-5 h-5 ${isDanger ? 'text-danger-500' : 'text-warning-500'}`} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-gray-900">{state.title}</h3>
            <p className="text-sm text-gray-500 mt-1 leading-relaxed">{state.description}</p>
          </div>
        </div>

        {state.requireReason && (
          <div className="mb-4">
            <label className="text-sm font-medium text-gray-700 mb-1.5 block">
              Reason for this action (required for audit)
            </label>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="e.g., Abuse detection: 95% failure rate, suspected spam campaign"
              className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 p-3 resize-none outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors"
              rows={3}
            />
          </div>
        )}

        <div className="flex gap-3 justify-end">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onSubmit(reason || 'No reason provided')}
            disabled={state.requireReason && !reason.trim()}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              isDanger
                ? 'bg-danger-600 text-white hover:bg-danger-700'
                : 'bg-warning-600 text-white hover:bg-warning-700'
            }`}
          >
            Confirm action
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Action Button ────────────────────────────────────────────────

function ActionButton({
  label, icon: Icon, onClick, severity = 'warning', disabled = false, loading = false
}: {
  label: string; icon: any; onClick: () => void;
  severity?: 'warning' | 'danger' | 'safe'; disabled?: boolean; loading?: boolean;
}) {
  const styles = {
    safe:    'border-gray-300 text-gray-700 hover:bg-gray-50',
    warning: 'border-warning-300 text-warning-700 bg-warning-50 hover:bg-warning-100',
    danger:  'border-danger-300 text-danger-700 bg-danger-50 hover:bg-danger-100',
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      className={`flex items-center gap-2 px-3 py-2 text-sm font-medium border rounded-lg transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${styles[severity]}`}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
      {label}
    </button>
  );
}

// ─── Control Section Container ────────────────────────────────────

function ControlSection({ id, title, icon: Icon, iconColor, children }: any) {
  return (
    <div id={id} className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-gray-100 flex items-center gap-2">
        <Icon className={`w-4 h-4 ${iconColor}`} />
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      </div>
      <div className="p-5 space-y-3">{children}</div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────

export function AdminControlPlane() {
  const { getToken, isLoaded, userId } = useAuth();
  const [loading, setLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [drainModeActive, setDrainModeActive] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>({
    open: false, title: '', description: '', severity: 'warning', onConfirm: () => {}
  });

  // Campaign ID / Account ID inputs for targeted actions
  const [campaignInput, setCampaignInput] = useState('');
  const [accountInput, setAccountInput] = useState('');
  const [sessionInput, setSessionInput] = useState('');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerMessage, setBannerMessage] = useState('');
  const [bannerSeverity, setBannerSeverity] = useState<'INFO' | 'WARNING' | 'CRITICAL'>('WARNING');

  // Fetch audit log
  const fetchAuditLog = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api-backend/admin/audit-log?limit=30', {
        headers: { Authorization: `Bearer ${token}` }
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data.success) setAuditLog(data.log || []);
      } else {
        console.error('Expected JSON from admin audit-log endpoint.');
      }
    } catch { /* silent */ }
  }, [getToken, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchAuditLog();
    }
  }, [isLoaded, userId, fetchAuditLog]);

  // Socket for realtime action feedback
  useEffect(() => {
    if (!isLoaded || !userId) return;
    let socket: Socket;
    const init = async () => {
      const token = await getToken();
      if (!token) return;
      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', { auth: { token } });
      socket.emit('subscribe_admin_telemetry');
      socket.on('admin_action_feedback', (fb: ActionFeedback) => {
        setFeedback(prev => [fb, ...prev].slice(0, 20));
        if (fb.phase === 'completed') {
          fetchAuditLog();
          if (fb.actionType.startsWith('QUEUE_DRAIN')) {
            setDrainModeActive(fb.actionType === 'QUEUE_DRAIN_ENABLE');
          }
        }
      });
    };
    init();
    return () => { socket?.disconnect(); };
  }, [isLoaded, userId, getToken, fetchAuditLog]);

  // Generic API action executor
  const executeAction = useCallback(async (
    endpoint: string, method: string, body: object, loadingKey: string
  ) => {
    setLoading(loadingKey);
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Action failed');
      return data;
    } finally {
      setLoading(null);
    }
  }, [getToken]);

  // Open confirmation dialog
  const requireConfirm = (opts: Omit<ConfirmState, 'open'>) => {
    setConfirm({ open: true, ...opts });
  };

  const closeConfirm = () => setConfirm(prev => ({ ...prev, open: false }));

  // ─── Action Handlers ───────────────────────────────────────────

  const handleCampaignPause = () => {
    if (!campaignInput.trim()) return;
    requireConfirm({
      title: 'Pause campaign',
      description: `Pause campaign "${campaignInput}"? The worker will checkpoint cleanly at the next safe boundary. The campaign can be resumed.`,
      severity: 'warning',
      requireReason: true,
      onConfirm: async () => {
        closeConfirm();
        await executeAction(`/admin/campaigns/${campaignInput}/pause`, 'POST', { reason: (confirm as any)._reason }, 'campaign_pause');
      }
    });
  };

  const handleCampaignResume = () => {
    if (!campaignInput.trim()) return;
    setIsLegalModalOpen(true);
  };

  const handleCampaignResumeConfirm = async () => {
    setIsLegalModalOpen(false);
    await executeAction(`/admin/campaigns/${campaignInput}/resume`, 'POST', { reason: 'Admin resume' }, 'campaign_resume');
  };

  const handleCampaignCancel = () => {
    if (!campaignInput.trim()) return;
    requireConfirm({
      title: 'Cancel campaign — irreversible',
      description: `Cancel campaign "${campaignInput}"? All pending contacts will be skipped and credits refunded. This cannot be undone.`,
      severity: 'danger',
      requireReason: true,
      onConfirm: async () => {
        closeConfirm();
        await executeAction(`/admin/campaigns/${campaignInput}/cancel`, 'POST', { reason: 'Admin force-cancel' }, 'campaign_cancel');
      }
    });
  };

  const handleSessionCooldown = () => {
    if (!sessionInput.trim()) return;
    requireConfirm({
      title: 'Trigger 24h session cooldown',
      description: `Quarantine session "${sessionInput}"? The session will be restricted for 24 hours. All campaigns using this session will halt at next checkpoint.`,
      severity: 'danger',
      requireReason: true,
      onConfirm: async () => {
        closeConfirm();
        await executeAction(`/admin/sessions/${sessionInput}/cooldown`, 'POST', { profileId: accountInput, reason: 'Admin cooldown trigger' }, 'session_cooldown');
      }
    });
  };

  const handleDrainToggle = () => {
    const enableDrain = !drainModeActive;
    requireConfirm({
      title: enableDrain ? 'Enable global drain mode' : 'Disable drain mode',
      description: enableDrain
        ? 'Pauses ALL BullMQ queues globally. No new campaign or message jobs will be processed. Existing active jobs finish cleanly. Use during maintenance or Redis issues.'
        : 'Resume all BullMQ queues. Processing will restart for all waiting jobs immediately.',
      severity: enableDrain ? 'danger' : 'warning',
      requireReason: enableDrain,
      onConfirm: async () => {
        closeConfirm();
        const endpoint = enableDrain ? '/admin/queues/drain' : '/admin/queues/drain/disable';
        await executeAction(endpoint, 'POST', { reason: 'Admin drain mode toggle' }, 'drain_mode');
      }
    });
  };

  const handleAccountSuspend = () => {
    if (!accountInput.trim()) return;
    requireConfirm({
      title: 'Suspend account — emergency action',
      description: `Suspend account "${accountInput}"? ALL running campaigns will be force-cancelled with full credit refunds. Subscription will be set to SUSPENDED. The user will be notified.`,
      severity: 'danger',
      requireReason: true,
      onConfirm: async () => {
        closeConfirm();
        await executeAction(`/admin/accounts/${accountInput}/suspend`, 'POST', { reason: 'Admin emergency suspension' }, 'account_suspend');
      }
    });
  };

  const handleBannerBroadcast = async () => {
    if (!bannerTitle.trim() || !bannerMessage.trim()) return;
    await executeAction('/admin/infra/banner', 'POST', {
      severity: bannerSeverity,
      title: bannerTitle,
      message: bannerMessage
    }, 'infra_banner');
    setBannerTitle('');
    setBannerMessage('');
  };

  // ─── Confirm dialog with reason capture ───────────────────────
  const handleConfirmSubmit = (reason: string) => {
    const orig = confirm.onConfirm;
    (confirm as any)._reason = reason;
    orig();
  };

  // ─── Render ────────────────────────────────────────────────────

  return (
    <div className="space-y-6">

      {/* Realtime Action Feedback Strip */}
      {feedback.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-400 mb-2">Operational feedback</p>
          {feedback.slice(0, 5).map((fb, i) => (
            <div key={i} className={`flex items-center gap-3 px-4 py-2.5 rounded-lg border text-sm ${PHASE_STYLES[fb.phase]}`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${OUTCOME_DOT[fb.phase] || 'bg-gray-400'}`} />
              <span className="text-gray-400 text-xs">{new Date(fb.timestamp).toLocaleTimeString('en-US', { hour12: false })}</span>
              <span className="font-semibold">{fb.actionType}</span>
              <span className="text-gray-500">→ {fb.phase.charAt(0).toUpperCase() + fb.phase.slice(1)}</span>
              {fb.message && <span className="text-gray-400 ml-auto truncate text-xs">{fb.message}</span>}
              {fb.error && <span className="text-danger-600 ml-auto truncate text-xs">{fb.error}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Left Column */}
        <div className="space-y-4">

          {/* Campaign Controls */}
          <ControlSection title="Campaign controls" icon={Zap} iconColor="text-warning-500">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">Campaign ID</label>
              <input
                value={campaignInput}
                onChange={e => setCampaignInput(e.target.value)}
                placeholder="e.g. a8f2-..."
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 font-mono outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors mb-3"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton label="Pause" icon={Pause} severity="warning" onClick={handleCampaignPause} loading={loading === 'campaign_pause'} />
              <ActionButton label="Resume" icon={Play} severity="safe" onClick={handleCampaignResume} loading={loading === 'campaign_resume'} />
              <ActionButton label="Cancel" icon={X} severity="danger" onClick={handleCampaignCancel} loading={loading === 'campaign_cancel'} />
            </div>
          </ControlSection>

          {/* Session Protection */}
          <ControlSection title="Session protection" icon={Shield} iconColor="text-violet-500">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">Session ID</label>
              <input
                value={sessionInput}
                onChange={e => setSessionInput(e.target.value)}
                placeholder="e.g. session_abc"
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 font-mono outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors mb-1.5"
              />
              <label className="text-sm font-medium text-gray-700 mb-1.5 block mt-2">Account profile ID (for notification)</label>
              <input
                value={accountInput}
                onChange={e => setAccountInput(e.target.value)}
                placeholder="e.g. UUID..."
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 font-mono outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors mb-3"
              />
            </div>
            <ActionButton label="Trigger 24h cooldown" icon={Lock} severity="danger" onClick={handleSessionCooldown} loading={loading === 'session_cooldown'} />
          </ControlSection>

          {/* Queue Operations */}
          <ControlSection id="queue-operations" title="Queue operations" icon={ServerCrash} iconColor="text-danger-500">
            <div className={`flex items-center gap-2 mb-3 px-3 py-2 rounded-lg text-sm font-medium ${
              drainModeActive
                ? 'bg-danger-50 border border-danger-200 text-danger-700'
                : 'bg-gray-50 border border-gray-200 text-gray-600'
            }`}>
              <Wifi className="w-3.5 h-3.5" />
              <span>Drain mode: {drainModeActive ? 'Active — no jobs processing' : 'Off — normal operation'}</span>
            </div>
            <ActionButton
              label={drainModeActive ? "Disable drain mode" : "Enable drain mode"}
              icon={drainModeActive ? Play : Pause}
              severity={drainModeActive ? 'safe' : 'danger'}
              onClick={handleDrainToggle}
              loading={loading === 'drain_mode'}
            />
          </ControlSection>

        </div>

        {/* Right Column */}
        <div className="space-y-4">

          {/* Abuse Mitigation */}
          <ControlSection title="Abuse mitigation" icon={Ban} iconColor="text-danger-500">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">Target profile UUID</label>
              <input
                value={accountInput}
                onChange={e => setAccountInput(e.target.value)}
                placeholder="e.g. UUID..."
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 font-mono outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors mb-3"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton label="Suspend account" icon={Lock} severity="danger" onClick={handleAccountSuspend} loading={loading === 'account_suspend'} />
              <ActionButton
                label="Rate cap (50/hr)"
                icon={Gauge}
                severity="warning"
                disabled={!accountInput.trim()}
                loading={loading === 'rate_cap'}
                onClick={async () => {
                  if (!accountInput.trim()) return;
                  await executeAction(`/admin/accounts/${accountInput}/rate-cap`, 'POST', { reason: 'Admin rate cap', capPerHour: 50 }, 'rate_cap');
                }}
              />
            </div>
          </ControlSection>

          {/* Infrastructure Banner */}
          <ControlSection title="Infrastructure broadcast" icon={Megaphone} iconColor="text-primary-500">
            <div className="space-y-3">
              <div className="flex gap-2">
                {(['INFO', 'WARNING', 'CRITICAL'] as const).map(s => (
                  <button
                    key={s}
                    onClick={() => setBannerSeverity(s)}
                    className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${bannerSeverity === s
                      ? s === 'CRITICAL' ? 'border-danger-300 text-danger-700 bg-danger-50'
                        : s === 'WARNING' ? 'border-warning-300 text-warning-700 bg-warning-50'
                        : 'border-primary-300 text-primary-700 bg-primary-50'
                      : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                    }`}
                  >{s === 'INFO' ? 'Info' : s === 'WARNING' ? 'Warning' : 'Critical'}</button>
                ))}
              </div>
              <input
                value={bannerTitle}
                onChange={e => setBannerTitle(e.target.value)}
                placeholder="Banner title (e.g. Scheduled Maintenance)"
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors"
              />
              <textarea
                value={bannerMessage}
                onChange={e => setBannerMessage(e.target.value)}
                placeholder="Detailed message to broadcast to all connected users..."
                className="w-full bg-white border border-gray-300 rounded-lg text-sm text-gray-900 px-3 py-2 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-colors resize-none"
                rows={2}
              />
              <ActionButton
                label="Broadcast banner"
                icon={Radio}
                severity="warning"
                disabled={!bannerTitle.trim() || !bannerMessage.trim()}
                loading={loading === 'infra_banner'}
                onClick={handleBannerBroadcast}
              />
            </div>
          </ControlSection>

          {/* Audit Timeline */}
          <ControlSection title="Operational audit log" icon={FileText} iconColor="text-success-500">
            <div className="flex justify-end mb-2">
              <button onClick={fetchAuditLog} className="flex items-center gap-1.5 text-xs font-medium text-gray-400 hover:text-gray-600 transition-colors">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {auditLog.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-8">No audit entries</p>
              ) : auditLog.map(entry => (
                <div key={entry.id} className="flex items-start gap-2 text-sm border border-gray-100 rounded-lg px-3 py-2.5 bg-gray-50">
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${OUTCOME_DOT[entry.outcome] || 'bg-gray-400'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs text-gray-400">{new Date(entry.created_at).toLocaleTimeString('en-US', { hour12: false })}</span>
                      <span className="text-primary-700 font-semibold text-sm">{entry.action_type}</span>
                      <span className={`ml-auto inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        entry.outcome === 'completed' ? 'bg-success-50 text-success-700' :
                        entry.outcome === 'failed' ? 'bg-danger-50 text-danger-700' :
                        'bg-primary-50 text-primary-700'
                      }`}>
                        {entry.outcome.charAt(0).toUpperCase() + entry.outcome.slice(1)}
                      </span>
                    </div>
                    <span className="text-gray-500 truncate block text-xs">
                      {entry.target_type}:<span className="font-mono">{entry.target_id.slice(0,12)}</span>… — {entry.reason}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </ControlSection>

        </div>
      </div>

      <ConfirmDialog state={confirm} onCancel={closeConfirm} onSubmit={handleConfirmSubmit} />
    </div>
  );
}
