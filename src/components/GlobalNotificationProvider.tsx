'use client';

/**
 * GlobalNotificationProvider
 * 
 * Mounts a persistent socket connection at the app root.
 * Pushes operational toast notifications to the user for:
 * - Credit warnings (low balance, exhausted)
 * - Warmup throttle activations (why only 50 msgs today)
 * - Circuit breaker trips (number protection activated)
 * - Subscription state changes
 * - Campaign completions
 */

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';
import {
  AlertTriangle, CheckCircle2, Zap, Shield, Clock,
  Info, X, TrendingDown, Wallet
} from 'lucide-react';

// ─── Toast Types ──────────────────────────────────────────────────────────────

export type ToastSeverity = 'info' | 'success' | 'warning' | 'danger' | 'operational';

export interface Toast {
  id: string;
  severity: ToastSeverity;
  title: string;
  message: string;
  action?: { label: string; href: string };
  duration?: number; // ms, 0 = persistent
}

// ─── Context ──────────────────────────────────────────────────────────────────

interface NotificationContextValue {
  toasts: Toast[];
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  wallet: { 
    monthly: number; 
    topup: number; 
    reserved: number;
    nextExpiringAmount?: number;
    nextExpiringDate?: string | null;
  } | null;
}

const NotificationContext = createContext<NotificationContextValue>({
  toasts: [],
  pushToast: () => {},
  dismissToast: () => {},
  wallet: null,
});

export const useNotifications = () => useContext(NotificationContext);

// ─── Icon helper ─────────────────────────────────────────────────────────────

const ICONS: Record<ToastSeverity, React.ReactNode> = {
  info:        <Info className="w-4 h-4 shrink-0" />,
  success:     <CheckCircle2 className="w-4 h-4 shrink-0" />,
  warning:     <AlertTriangle className="w-4 h-4 shrink-0" />,
  danger:      <Shield className="w-4 h-4 shrink-0" />,
  operational: <Zap className="w-4 h-4 shrink-0" />,
};

const SEVERITY_STYLES: Record<ToastSeverity, string> = {
  info:        'border-blue-200 bg-blue-50 text-blue-700',
  success:     'border-green-200 bg-green-50 text-green-700',
  warning:     'border-amber-200 bg-amber-50 text-amber-700',
  danger:      'border-red-200 bg-red-50 text-red-700',
  operational: 'border-purple-200 bg-purple-50 text-purple-700',
};

// ─── Toast Component ─────────────────────────────────────────────────────────

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const style = SEVERITY_STYLES[toast.severity];

  useEffect(() => {
    const duration = toast.duration ?? 6000;
    if (duration === 0) return;
    const t = setTimeout(onDismiss, duration);
    return () => clearTimeout(t);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div className={`w-full max-w-sm flex items-start gap-3 p-4 rounded-xl border shadow-elevated font-sans animate-slide-down ${style} bg-white`}>
      <span className="mt-0.5">{ICONS[toast.severity]}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold mb-0.5">{toast.title}</p>
        <p className="text-sm text-gray-600 leading-snug">{toast.message}</p>
        {toast.action && (
          <a
            href={toast.action.href}
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2 hover:opacity-80 transition-opacity"
          >
            {toast.action.label} →
          </a>
        )}
      </div>
      <button onClick={onDismiss} className="text-gray-400 hover:text-gray-600 transition-colors mt-0.5">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ─── Toast Container ─────────────────────────────────────────────────────────

function ToastContainer({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[9999] flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} onDismiss={() => onDismiss(t.id)} />
        </div>
      ))}
    </div>
  );
}

// ─── Provider ────────────────────────────────────────────────────────────────

export function GlobalNotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const { getToken } = useAuth();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [wallet, setWallet] = useState<NotificationContextValue['wallet']>(null);
  const socketRef = useRef<Socket | null>(null);

  const pushToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    setToasts(prev => [...prev.slice(-4), { ...t, id }]); // max 5 at once
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Initial wallet hydration
  useEffect(() => {
    if (!user) return;
    const hydrateWallet = async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch('/api-backend/billing/wallet', {
          headers: { Authorization: `Bearer ${token}` }
        });
        const contentType = res.headers.get("content-type");
        if (contentType && contentType.indexOf("application/json") !== -1) {
          const data = await res.json();
          if (data.wallet) setWallet(data.wallet);
        }
      } catch { /* silent */ }
    };
    hydrateWallet();
  }, [user, getToken]);

  // Socket connection for global operational events
  useEffect(() => {
    if (!user) return;
    let socket: Socket;

    const init = async () => {
      const token = await getToken();
      if (!token) return;

      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token },
        reconnection: true,
        reconnectionDelay: 2000,
      });
      socketRef.current = socket;

      // ── Wallet Events ──────────────────────────────────────────
      socket.on('wallet_updated', (payload: any) => {
        // Refresh wallet state
        getToken().then(t => {
          if (!t) return;
          fetch('/api-backend/billing/wallet', { headers: { Authorization: `Bearer ${t}` } })
            .then(r => {
              const contentType = r.headers.get("content-type");
              if (contentType && contentType.indexOf("application/json") !== -1) {
                return r.json();
              }
              throw new Error("Invalid response content type");
            })
            .then(d => { if (d.wallet) setWallet(d.wallet); })
            .catch(() => {});
        });

        if (payload.event === 'topup_processed') {
          pushToast({
            severity: 'success',
            title: 'Credits Secured',
            message: `${payload.creditsAdded?.toLocaleString()} credits added to your rollover wallet.`,
            action: { label: 'View Ledger', href: '/dashboard/transaction-history' }
          });
        }
      });

      // ── Credit Warning Events ──────────────────────────────────
      socket.on('credits_low', (payload: { remaining: number; threshold: number }) => {
        pushToast({
          severity: 'warning',
          title: 'Low Credit Balance',
          message: `Only ${payload.remaining} credits remaining. Campaigns may pause when exhausted.`,
          action: { label: 'Topup Now', href: '/dashboard/buy-credits' },
          duration: 10000
        });
      });

      socket.on('credits_exhausted', () => {
        pushToast({
          severity: 'danger',
          title: 'Credits Exhausted',
          message: 'Your credit balance has reached zero. Running campaigns are paused. Refunds for undelivered messages are being processed.',
          action: { label: 'Topup to Resume', href: '/dashboard/buy-credits' },
          duration: 0 // Persistent
        });
      });

      // ── Warmup Engine Events ───────────────────────────────────
      socket.on('warmup_throttle_activated', (payload: { sessionId: string; dailyLimit: number; day: number }) => {
        pushToast({
          severity: 'operational',
          title: 'Warmup Throttle Active',
          message: `Number protection enabled. Day ${payload.day} warmup: limited to ${payload.dailyLimit} messages today to protect your WhatsApp session from being banned.`,
          duration: 8000
        });
      });

      socket.on('warmup_limit_reached', (payload: { sessionId: string; sent: number; limit: number }) => {
        pushToast({
          severity: 'warning',
          title: `Daily Warmup Limit Reached`,
          message: `${payload.sent} / ${payload.limit} messages sent today. Campaign is pausing until tomorrow to protect your number reputation. This is expected during warmup.`,
          duration: 0,
          action: { label: 'Learn More', href: '/dashboard/subscription' }
        });
      });

      // ── Circuit Breaker Events ─────────────────────────────────
      socket.on('circuit_breaker_tripped', (payload: { sessionId: string; failureRate: number }) => {
        pushToast({
          severity: 'danger',
          title: 'Circuit Breaker Triggered',
          message: `PingFlow halted sends on ${payload.sessionId} — ${Math.round(payload.failureRate * 100)}% failure rate detected. Your number is being protected from a ban. Campaign paused safely.`,
          duration: 0,
          action: { label: 'View Sessions', href: '/dashboard/link' }
        });
      });

      // ── Subscription Events ────────────────────────────────────
      socket.on('subscription_status_changed', (payload: { status: string; message: string }) => {
        if (payload.status === 'PAST_DUE') {
          pushToast({
            severity: 'warning',
            title: 'Payment Failed',
            message: 'Your subscription payment failed. You have a 72-hour grace period before workers are paused.',
            action: { label: 'Retry Payment', href: '/dashboard/subscription' },
            duration: 0
          });
        } else if (payload.status === 'SUSPENDED') {
          pushToast({
            severity: 'danger',
            title: 'Account Suspended',
            message: 'Workers halted. Campaigns paused at last checkpoint. All data preserved. Restore access by updating payment.',
            action: { label: 'Restore Now', href: '/dashboard/subscription' },
            duration: 0
          });
        }
      });

      // ── Campaign Events ────────────────────────────────────────
      socket.on('campaign_completed', (payload: { campaignName: string; sent: number; failed: number }) => {
        pushToast({
          severity: 'success',
          title: 'Campaign Completed',
          message: `"${payload.campaignName}" finished. ${payload.sent} sent, ${payload.failed} failed.`,
          action: { label: 'View Details', href: '/dashboard/campaigns' }
        });
      });

      socket.on('campaign_paused_protection', (payload: { campaignName: string; reason: string }) => {
        pushToast({
          severity: 'operational',
          title: 'Campaign Auto-Paused',
          message: `"${payload.campaignName}" paused by PingFlow safety protocols: ${payload.reason}`,
          duration: 8000,
          action: { label: 'View Campaign', href: '/dashboard/campaigns' }
        });
      });

      // ── Infrastructure Banner (Admin-Broadcast) ────────────────
      socket.on('infrastructure_banner', (payload: { severity: string; title: string; message: string }) => {
        const severityMap: Record<string, any> = {
          INFO:     'info',
          WARNING:  'warning',
          CRITICAL: 'danger'
        };
        pushToast({
          severity: severityMap[payload.severity] || 'warning',
          title: payload.title,
          message: payload.message,
          duration: payload.severity === 'CRITICAL' ? 0 : 12000, // Critical = persistent
        });
      });

      // ── Account Suspended Notification ─────────────────────────
      socket.on('account_suspended', (payload: { reason: string; message: string }) => {
        pushToast({
          severity: 'danger',
          title: 'Account Suspended',
          message: payload.message,
          action: { label: 'Contact Support', href: '/dashboard/subscription' },
          duration: 0
        });
      });
    };

    init();
    return () => { socket?.disconnect(); };
  }, [user, getToken, pushToast]);

  return (
    <NotificationContext.Provider value={{ toasts, pushToast, dismissToast, wallet }}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </NotificationContext.Provider>
  );
}
