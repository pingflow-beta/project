'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import { QRCodeSVG } from 'qrcode.react';
import { io, Socket } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Smartphone, Loader2, Plus, Trash2, Shield, Zap, AlertTriangle, CheckCircle2,
  TrendingUp, Clock, Activity, Lock, RefreshCw, ChevronRight, Ban, Flame,
  MoreVertical, Edit2, Play, ExternalLink, HelpCircle, X, Check, Eye
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

type RepStatus = 'WARMUP' | 'TRUSTED' | 'RESTRICTED' | 'BANNED';
type ConnStatus = 'connected' | 'linking' | 'disconnected';

interface HealthSession {
  session_id: string;
  status: RepStatus;
  total_sent: number;
  total_failed: number;
  disconnect_count: number;
  first_connected_at: string;
  daysActive: number;
  warmupStage: string | null;
  dailyLimit: number | null;
  isWarmupPhase: boolean;
  safeRemaining: number | null;
  failureRate: number;
  throughputMultiplier: number;
  throughputLabel: string;
  survivabilityScore: number;
}

interface WASession {
  sessionId: string;
  phone: string | null;
  status: ConnStatus;
}

interface TimelineEvent {
  id: string;
  title: string;
  description: string;
  time: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

// ─── Health config with business wording ────────────────────────────────────────

const HEALTH_CONFIG: Record<RepStatus, {
  label: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
  border: string;
  barColor: string;
  headline: string;
  detail: string;
}> = {
  WARMUP: {
    label: 'Warming Up',
    icon: <Flame className="w-3.5 h-3.5" />,
    color: 'text-warning-700',
    bg: 'bg-warning-50',
    border: 'border-warning-200',
    barColor: 'bg-warning-500',
    headline: 'Safe warmup pacing active',
    detail: 'PingFlow is gradually building your sending reputation to prevent account blocks by automatically managing delivery volumes.',
  },
  TRUSTED: {
    label: 'Healthy',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    color: 'text-success-700',
    bg: 'bg-success-50',
    border: 'border-success-200',
    barColor: 'bg-success-500',
    headline: 'High sending reputation',
    detail: 'Optimal connection quality. Messages are sent securely and with standard anti-ban delivery spacing.',
  },
  RESTRICTED: {
    label: 'Needs Attention',
    icon: <Shield className="w-3.5 h-3.5" />,
    color: 'text-danger-700',
    bg: 'bg-danger-50',
    border: 'border-danger-200',
    barColor: 'bg-danger-500',
    headline: 'Sending paused temporarily',
    detail: 'To protect your sending safety due to a high bounce/failure rate, sending has been paused. Pacing will adjust and automatically resume.',
  },
  BANNED: {
    label: 'Risk Level High',
    icon: <Ban className="w-3.5 h-3.5" />,
    color: 'text-danger-700',
    bg: 'bg-danger-50',
    border: 'border-danger-200',
    barColor: 'bg-danger-500',
    headline: 'Delivery risk detected',
    detail: 'Unusual WhatsApp connectivity logs detected. We recommend reconnecting this number immediately to avoid sending issues.',
  },
};

const WARMUP_LIMITS: Record<string, { limit: number; next: string }> = {
  DAY_1: { limit: 50, next: '200 tomorrow' },
  DAY_2: { limit: 200, next: '500 tomorrow' },
  DAY_3: { limit: 500, next: 'Unlimited after warmup' },
};

// ─── Score Circle ─────────────────────────────────────────────────────────────

function ScoreCircle({ score }: { score: number }) {
  const color = score >= 90 ? '#10b981' : score >= 70 ? '#f59e0b' : '#f43f5e';
  const r = 18;
  const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  return (
    <div className="relative w-12 h-12 shrink-0">
      <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={r} fill="none" stroke="#e5e7eb" strokeWidth="3" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3.5"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1)' }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-gray-900">
        {score}%
      </span>
    </div>
  );
}

// ─── Main Page Component ──────────────────────────────────────────────────────

export default function LinkWhatsAppPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();

  const [connSessions, setConnSessions] = useState<WASession[]>([]);
  const [healthSessions, setHealthSessions] = useState<HealthSession[]>([]);
  const [qrCode, setQrCode] = useState<{ sid: string; qr: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  // Menu and modal states
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ sid: string; name: string } | null>(null);
  const [friendlyNames, setFriendlyNames] = useState<Record<string, string>>({});

  // Live Timeline Logs
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([
    {
      id: 'init-setup',
      title: 'Reputation safeguard active',
      description: 'Intelligent anti-ban queue monitoring loaded successfully.',
      time: 'System startup',
      type: 'info'
    }
  ]);

  const socketRef = useRef<Socket | null>(null);
  const pendingRef = useRef<string | null>(null);

  // Load custom friendly names from LocalStorage
  useEffect(() => {
    if (user?.id) {
      const saved = localStorage.getItem(`pingflow_session_labels_${user.id}`);
      if (saved) {
        try {
          setFriendlyNames(JSON.parse(saved));
        } catch (_) {}
      }
    }
  }, [user]);

  // Save friendly names to LocalStorage
  const saveFriendlyName = (sid: string, newLabel: string) => {
    if (!user?.id) return;
    const updated = { ...friendlyNames, [sid]: newLabel };
    setFriendlyNames(updated);
    localStorage.setItem(`pingflow_session_labels_${user.id}`, JSON.stringify(updated));
    setRenameTarget(null);
    addTimelineEvent('Number renamed', `Assigned friendly nickname "${newLabel}" to session.`, 'info');
  };

  const addTimelineEvent = useCallback((title: string, description: string, type: TimelineEvent['type']) => {
    const formattedTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setTimelineEvents(prev => [
      {
        id: `${Date.now()}-${Math.random()}`,
        title,
        description,
        time: formattedTime,
        type
      },
      ...prev.slice(0, 9) // keep top 10 logs
    ]);
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api-backend/sessions/health', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setHealthSessions(data.sessions || []);
      }
    } catch (err) {
      console.error('Error fetching health state:', err);
    }
  }, [getToken]);

  // Connect socket and register listeners
  useEffect(() => {
    if (!isLoaded || !user) return;

    const init = async () => {
      const token = await getToken();
      if (!token) return;

      const socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token }
      });
      socketRef.current = socket;

      socket.emit('check_sessions', { profileId: user.id });

      socket.on('sessions_list', ({ sessions }) => {
        setConnSessions(sessions);
      });

      socket.on('whatsapp_qr', ({ sessionId, qr }) => {
        if (sessionId === pendingRef.current) {
          setQrCode({ sid: sessionId, qr });
          setLoading(false);
          addTimelineEvent('Connection Code Ready', 'Pairing QR code generated. Waiting for device scan.', 'info');
        }
      });

      socket.on('whatsapp_ready', ({ sessionId, phone }) => {
        setConnSessions(prev => {
          const exists = prev.find(s => s.sessionId === sessionId);
          if (exists) {
            return prev.map(s => s.sessionId === sessionId ? { ...s, phone, status: 'connected' } : s);
          }
          return [...prev, { sessionId, phone, status: 'connected' }];
        });
        if (sessionId === pendingRef.current) {
          setQrCode(null);
          pendingRef.current = null;
        }
        fetchHealth();
        addTimelineEvent('WhatsApp Connected', `Number +${phone} successfully authenticated and active.`, 'success');
      });

      socket.on('whatsapp_disconnected', ({ sessionId }) => {
        setConnSessions(prev => prev.filter(s => s.sessionId !== sessionId));
        if (sessionId === pendingRef.current) {
          setQrCode(null);
          pendingRef.current = null;
        }
        fetchHealth();
        addTimelineEvent('Connection Terminated', 'WhatsApp session logged out or disconnected.', 'warning');
      });

      socket.on('whatsapp_error', ({ sessionId, message }) => {
        addTimelineEvent('Connection Error', message || 'Could not verify WhatsApp connection.', 'error');
        setLoading(false);
      });

      // Realtime updates
      socket.on('session_health_updated', () => {
        fetchHealth();
        addTimelineEvent('Safeguard Status Refreshed', 'Sending reputation signals updated.', 'info');
      });

      socket.on('circuit_breaker_tripped', () => {
        fetchHealth();
        addTimelineEvent('Smart Protection Triggered', 'Delivery temporarily adjusted due to delivery bounces.', 'warning');
      });

      socket.on('warmup_limit_reached', () => {
        fetchHealth();
        addTimelineEvent('Warmup Cap Limit Reached', 'Daily safe warmup limit reached. Limits reset tomorrow.', 'warning');
      });
    };

    init();
    fetchHealth();
    return () => {
      socketRef.current?.disconnect();
    };
  }, [isLoaded, user, getToken, fetchHealth, addTimelineEvent]);

  const addDevice = () => {
    if (!socketRef.current || !user) return;

    if (!socketRef.current.connected) {
      addTimelineEvent('Connection Error', 'Authentication expired or server offline. Please refresh the page.', 'error');
      alert("Session expired or server disconnected. Please refresh the page to reconnect.");
      return;
    }

    setLoading(true);
    setQrCode(null);
    const sid = `${user.id}_${Date.now()}`;
    pendingRef.current = sid;
    socketRef.current.emit('init_whatsapp', { profileId: user.id, sessionId: sid });
    addTimelineEvent('Pairing Initiated', 'Preparing server process for WhatsApp authorization.', 'info');
  };

  const removeDevice = (sessionId: string) => {
    if (user && socketRef.current) {
      socketRef.current.emit('logout_whatsapp', { profileId: user.id, sessionId });
      addTimelineEvent('Disconnection Request Sent', 'Logging out WhatsApp session securely.', 'info');
    }
  };

  // Close menus when clicking outside
  useEffect(() => {
    const handleOutsideClick = () => setActiveMenuId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Merge conn + health data by sessionId
  const allSessionIds = Array.from(new Set([
    ...connSessions.map(s => s.sessionId),
    ...healthSessions.map(s => s.session_id),
  ]));

  return (
    <main className="p-4 sm:p-8 max-w-5xl mx-auto text-gray-900 font-sans min-h-screen bg-gray-50">

      {/* ─── SECTION 1: PAGE HEADER ─── */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900">WhatsApp Numbers</h2>
          <p className="text-gray-500 text-sm mt-1">Connect and manage your WhatsApp sending numbers.</p>
        </div>
        <div className="flex items-center gap-3 w-full md:w-auto">
          <button
            onClick={() => setShowSetupGuide(true)}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 transition-all duration-200"
          >
            <HelpCircle className="w-4 h-4 text-gray-400" />
            Setup Guide
          </button>

          <button
            onClick={addDevice}
            disabled={loading || !!qrCode}
            className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-primary-600 hover:bg-primary-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 shadow-sm"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Plus className="w-4 h-4 text-white" />}
            Connect WhatsApp
          </button>
        </div>
      </div>

      {/* Setup Guide Banner if active */}
      {showSetupGuide && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="mb-8 p-5 bg-primary-50 border border-primary-200 rounded-xl relative overflow-hidden"
        >
          <button
            onClick={() => setShowSetupGuide(false)}
            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
          >
            <X className="w-4 h-4" />
          </button>
          <h3 className="text-sm font-semibold text-gray-900 mb-2 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-primary-600" />
            Quick Setup Checklist
          </h3>
          <ul className="text-xs text-gray-600 space-y-2 mt-3 list-decimal list-inside pl-1">
            <li>Open the WhatsApp application on your mobile device.</li>
            <li>Tap <span className="text-gray-900 font-medium">Settings</span> or <span className="text-gray-900 font-medium">Linked Devices</span> in WhatsApp.</li>
            <li>Click <span className="text-gray-900 font-medium">Connect WhatsApp</span> above to open the QR Code on PingFlow.</li>
            <li>Tap <span className="text-gray-900 font-medium">Link a Device</span> and align your phone camera with the QR code.</li>
          </ul>
        </motion.div>
      )}

      {/* ─── SECTION 2: EMPTY STATE EXPERIENCE ─── */}
      {allSessionIds.length === 0 && !loading && !qrCode && (
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="py-16 px-6 flex flex-col items-center justify-center border border-dashed border-gray-300 rounded-2xl bg-gray-50/50"
        >
          {/* Visual CSS / SVG Phone pairing illustration */}
          <div className="relative w-44 h-44 mb-8 flex items-center justify-center">
            {/* Pulsing background orbits */}
            <div className="absolute inset-0 bg-primary-50 rounded-full animate-pulse" />
            <div className="absolute w-36 h-36 border border-gray-200 rounded-full animate-spin [animation-duration:15s]" />
            <div className="absolute w-28 h-28 border border-dashed border-primary-200 rounded-full" />

            {/* Simulated Phone Frame */}
            <div className="w-20 h-36 bg-white border-2 border-gray-300 rounded-2xl relative shadow-2xl flex flex-col items-center p-1.5 shrink-0 z-10">
              {/* Speaker pill */}
              <div className="w-8 h-1 bg-gray-200 rounded-full mb-2" />

              {/* Scan scanner ray */}
              <div className="absolute top-10 left-1 right-1 h-0.5 bg-primary-500/60 shadow-lg shadow-primary-400 animate-[bounce_3s_infinite]" />

              {/* Fake WhatsApp bubbles inside phone */}
              <div className="w-full flex flex-col gap-1.5 mt-2">
                <div className="w-3/4 h-2 bg-gray-200 rounded" />
                <div className="w-5/6 h-2 bg-primary-100 rounded self-end" />
                <div className="w-2/3 h-2 bg-gray-200 rounded" />
              </div>

              {/* Home Indicator */}
              <div className="absolute bottom-1 w-8 h-0.5 bg-gray-300 rounded" />
            </div>

            {/* Small floating elements */}
            <div className="absolute top-8 right-8 w-6 h-6 bg-white border border-gray-200 rounded-lg flex items-center justify-center shadow-lg transform rotate-6 animate-bounce">
              <span className="text-[10px] text-primary-600">✓</span>
            </div>
          </div>

          <h3 className="text-lg font-semibold text-gray-900 mb-2 text-center">Connect your first WhatsApp number</h3>
          <p className="text-gray-500 text-xs sm:text-sm max-w-md text-center mb-8 leading-relaxed">
            Scan a QR code using WhatsApp Business and start sending campaigns safely. Your number will be protected by our automatic warming technology.
          </p>

          {/* Benefit Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg mb-8 text-left w-full px-4">
            <div className="flex items-start gap-2.5">
              <div className="w-5 h-5 rounded-full bg-success-50 border border-success-200 flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3 text-success-600" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-900">Smart warmup protection</p>
                <p className="text-[11px] text-gray-500">Gradually pacing volumes to ensure high delivery status</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-5 h-5 rounded-full bg-success-50 border border-success-200 flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3 text-success-600" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-900">Multi-number sending</p>
                <p className="text-[11px] text-gray-500">Load balance high volume campaigns seamlessly</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-5 h-5 rounded-full bg-success-50 border border-success-200 flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3 text-success-600" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-900">Anti-ban pacing</p>
                <p className="text-[11px] text-gray-500">Human-like distribution algorithms protect your number</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-5 h-5 rounded-full bg-success-50 border border-success-200 flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3 text-success-600" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-900">Real-time delivery tracking</p>
                <p className="text-[11px] text-gray-500">Instant success analytics for all text campaigns</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto px-4">
            <button
              onClick={addDevice}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-all duration-200"
            >
              <Plus className="w-4 h-4 text-white" />
              Connect WhatsApp
            </button>
            <button
              onClick={() => setShowSetupGuide(true)}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition-all duration-200"
            >
              Watch Setup Guide
            </button>
          </div>
        </motion.div>
      )}

      {/* ─── SECTION 3: QR CONNECT MODAL / DRAWER FLOW ─── */}
      <AnimatePresence>
        {(loading || qrCode) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop Blur */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (qrCode?.sid) removeDevice(qrCode.sid);
                setQrCode(null);
                setLoading(false);
              }}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />

            {/* Modal Box */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative w-full max-w-md bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-2xl p-6 text-center"
            >
              {/* Header Close */}
              <button
                onClick={() => {
                  if (qrCode?.sid) removeDevice(qrCode.sid);
                  setQrCode(null);
                  setLoading(false);
                }}
                className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <h3 className="text-base font-semibold text-gray-900 mb-2">Connect WhatsApp</h3>
              <p className="text-gray-500 text-xs mb-6">Authorize PingFlow to send campaigns from your mobile number.</p>

              {loading ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="relative w-16 h-16 mb-4 flex items-center justify-center">
                    <div className="absolute inset-0 border-2 border-primary-100 rounded-full" />
                    <Loader2 className="w-10 h-10 text-primary-600 animate-spin" />
                  </div>
                  <p className="text-xs text-gray-900 font-semibold mb-1">Generating Connection</p>
                  <p className="text-[11px] text-gray-500">Preparing fresh pairing configuration, please wait...</p>
                </div>
              ) : qrCode && (
                <div className="flex flex-col items-center">

                  {/* QR SVG with white backdrop */}
                  <div className="bg-white p-4 rounded-xl shadow-lg border border-gray-200 mb-6 relative">
                    <QRCodeSVG value={qrCode.qr} size={180} />

                    {/* Corner accents */}
                    <div className="absolute -top-1 -left-1 w-4 h-4 border-t-2 border-l-2 border-primary-500 rounded-tl" />
                    <div className="absolute -top-1 -right-1 w-4 h-4 border-t-2 border-r-2 border-primary-500 rounded-tr" />
                    <div className="absolute -bottom-1 -left-1 w-4 h-4 border-b-2 border-l-2 border-primary-500 rounded-bl" />
                    <div className="absolute -bottom-1 -right-1 w-4 h-4 border-b-2 border-r-2 border-primary-500 rounded-br" />
                  </div>

                  {/* QR pairing state indicator */}
                  <div className="flex items-center gap-2 mb-6 px-3 py-1.5 rounded-full bg-primary-50 border border-primary-200">
                    <span className="w-2 h-2 rounded-full bg-primary-500 animate-ping" />
                    <span className="text-[10px] font-semibold text-primary-700 uppercase tracking-wider">Waiting for QR scan</span>
                  </div>

                  {/* Step instructions */}
                  <div className="text-left w-full bg-gray-50 p-4 border border-gray-200 rounded-xl space-y-3 mb-6">
                    <div className="flex items-start gap-2.5">
                      <span className="text-xs font-semibold text-primary-600 bg-primary-50 w-5 h-5 rounded-full flex items-center justify-center shrink-0">1</span>
                      <p className="text-xs text-gray-600 leading-relaxed">Open <span className="font-semibold text-gray-900">WhatsApp</span> on your mobile device</p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="text-xs font-semibold text-primary-600 bg-primary-50 w-5 h-5 rounded-full flex items-center justify-center shrink-0">2</span>
                      <p className="text-xs text-gray-600 leading-relaxed">Go to <span className="font-semibold text-gray-900">Linked Devices</span> in WhatsApp settings</p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="text-xs font-semibold text-primary-600 bg-primary-50 w-5 h-5 rounded-full flex items-center justify-center shrink-0">3</span>
                      <p className="text-xs text-gray-600 leading-relaxed">Choose <span className="font-semibold text-gray-900">Link a Device</span> and scan this QR code</p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (qrCode.sid) removeDevice(qrCode.sid);
                      setQrCode(null);
                      pendingRef.current = null;
                    }}
                    className="w-full py-2.5 rounded-lg text-xs font-semibold text-gray-500 hover:text-danger-600 hover:bg-danger-50 border border-transparent hover:border-danger-200 transition-all duration-200"
                  >
                    Cancel Setup
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── SECTION 4 & 5: CONNECTED SESSION CARDS & HEALTH ─── */}
      {allSessionIds.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {allSessionIds.map(sid => {
            const conn = connSessions.find(s => s.sessionId === sid) || { sessionId: sid, phone: null, status: 'disconnected' as ConnStatus };
            const health = healthSessions.find(h => h.session_id === sid);
            const repStatus: RepStatus = (health?.status as RepStatus) || 'WARMUP';
            const hCfg = HEALTH_CONFIG[repStatus];

            // Map connected state to status badges
            let statusLabel = 'Disconnected';
            let badgeBg = 'bg-gray-100 text-gray-600 border-gray-200';
            let dotColor = 'bg-gray-400';

            if (conn.status === 'connected') {
              if (repStatus === 'TRUSTED') {
                statusLabel = 'Healthy';
                badgeBg = 'bg-success-50 text-success-700 border-success-200';
                dotColor = 'bg-success-500 animate-pulse';
              } else if (repStatus === 'WARMUP') {
                statusLabel = 'Warming Up';
                badgeBg = 'bg-warning-50 text-warning-700 border-warning-200';
                dotColor = 'bg-warning-500 animate-pulse';
              } else if (repStatus === 'RESTRICTED') {
                statusLabel = 'Needs Attention';
                badgeBg = 'bg-danger-50 text-danger-700 border-danger-200';
                dotColor = 'bg-danger-500 animate-pulse';
              } else {
                statusLabel = 'Healthy';
                badgeBg = 'bg-success-50 text-success-700 border-success-200';
                dotColor = 'bg-success-500 animate-pulse';
              }
            } else if (conn.status === 'linking') {
              statusLabel = 'Connecting';
              badgeBg = 'bg-primary-50 text-primary-700 border-primary-200';
              dotColor = 'bg-primary-500 animate-bounce';
            }

            // Warmup math
            const limit = health?.dailyLimit || 50;
            const sent = Math.min(health?.total_sent || 0, limit);
            const warmupPct = Math.round((sent / limit) * 100);

            // Fetch custom label / nickname
            const customNickname = friendlyNames[sid] || '';

            return (
              <motion.div
                key={sid}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs hover:border-gray-300 transition-all duration-200 flex flex-col justify-between"
              >
                {/* Visual Status Indicator Top Stripe */}
                <div className={`h-1 w-full ${hCfg.barColor}`} />

                <div className="p-5 flex-1 flex flex-col">
                  {/* Card Title & Custom label area */}
                  <div className="flex items-start justify-between gap-3 mb-5 relative">
                    <div className="flex items-center gap-3">

                      {/* Avatar */}
                      <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center shrink-0">
                        {conn.status === 'connected' ? (
                          <Smartphone className="w-5 h-5 text-success-600" />
                        ) : conn.status === 'linking' ? (
                          <Loader2 className="w-5 h-5 text-primary-600 animate-spin" />
                        ) : (
                          <Smartphone className="w-5 h-5 text-gray-400" />
                        )}
                      </div>

                      <div>
                        {/* Session Nickname */}
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-sm font-semibold text-gray-900">
                            {customNickname || 'WhatsApp Sending Node'}
                          </h4>
                          <button
                            onClick={() => setRenameTarget({ sid, name: customNickname })}
                            className="p-1 text-gray-400 hover:text-gray-700 rounded"
                            title="Edit label"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        </div>

                        {/* Phone Number (Monospace font restricted specifically here) */}
                        <p className="text-[12px] font-mono text-gray-500 mt-0.5">
                          {conn.phone ? `+${conn.phone}` : 'Setup incomplete'}
                        </p>
                      </div>
                    </div>

                    {/* Right side connection badge */}
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium border rounded-full ${badgeBg}`}>
                        {statusLabel}
                      </span>
                    </div>
                  </div>

                  {/* Health ring details */}
                  {health && (
                    <div className="flex items-start gap-4 p-3 bg-gray-50 border border-gray-200 rounded-lg mb-5">
                      <ScoreCircle score={health.survivabilityScore} />
                      <div className="flex-1">
                        <p className="text-[11px] font-semibold text-gray-900">
                          {hCfg.headline}
                        </p>
                        <p className="text-[10px] text-gray-500 mt-0.5 leading-relaxed">
                          {hCfg.detail}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Send Pacing Mode Detail (warmup) */}
                  {health?.isWarmupPhase && (
                    <div className="mb-5">
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-1">
                          <Flame className="w-3.5 h-3.5 text-warning-600" />
                          <span className="text-[11px] font-medium text-warning-700">
                            Warmup Progress ({health.warmupStage?.replace('_', ' ') || 'Stage 1'})
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-gray-500">
                          {sent} / {limit} sends
                        </span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mb-1">
                        <div
                          className="h-full bg-warning-500 rounded-full transition-all duration-500"
                          style={{ width: `${warmupPct}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-gray-500 leading-normal">
                        Limits increase automatically every day. Remaining today: <span className="font-semibold text-gray-700 font-mono">{health.safeRemaining ?? limit - sent}</span>
                      </p>
                    </div>
                  )}

                  {/* Standard Limits Information for active/trusted nodes */}
                  {!health?.isWarmupPhase && conn.status === 'connected' && (
                    <div className="mb-5 grid grid-cols-2 gap-4 p-3 bg-gray-50 border border-gray-200 rounded-lg">
                      <div>
                        <span className="text-[9px] uppercase tracking-wider text-gray-500 font-medium">Daily Limit</span>
                        <p className="text-xs font-semibold text-gray-900 mt-0.5">
                          {health?.dailyLimit ? `${health.dailyLimit.toLocaleString()} messages` : 'Unlimited'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[9px] uppercase tracking-wider text-gray-500 font-medium">Total Sent</span>
                        <p className="text-xs font-semibold text-gray-900 mt-0.5 font-mono">
                          {(health?.total_sent || 0).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Active Campaigns using this number */}
                  <div className="mt-auto pt-3 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-gray-400" />
                      <span>Last active:</span>
                      <span className="text-gray-700">
                        {health?.first_connected_at
                          ? new Date(health.first_connected_at).toLocaleDateString()
                          : 'Recent'}
                      </span>
                    </div>

                    {/* Action dropdown anchor */}
                    <div className="relative">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuId(activeMenuId === sid ? null : sid);
                        }}
                        className="p-1 rounded-md hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {/* Dropdown overlay */}
                      <AnimatePresence>
                        {activeMenuId === sid && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 5 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 5 }}
                            className="absolute right-0 bottom-full mb-1 w-44 bg-white border border-gray-200 rounded-lg shadow-xl py-1 z-20 text-left"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <a
                              href={`/dashboard/campaigns/new?sessionId=${sid}`}
                              className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <Play className="w-3.5 h-3.5 text-success-600" />
                              Send Campaign
                            </a>
                            <button
                              onClick={() => {
                                setRenameTarget({ sid, name: customNickname });
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-gray-400" />
                              Rename Number
                            </button>
                            <button
                              onClick={() => {
                                addDevice(); // trigger pairing reconnect flow
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-gray-400 animate-spin-hover" />
                              Reconnect Node
                            </button>
                            <div className="h-px bg-gray-100 my-1" />
                            <button
                              onClick={() => {
                                removeDevice(sid);
                                setActiveMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-xs text-danger-600 hover:bg-danger-50 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Disconnect Number
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* ─── SECTION 7: LIVE ACTIVITY TIMELINE ─── */}
      <div className="mt-12 bg-white border border-gray-200 rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary-600" />
            <h3 className="text-sm font-semibold text-gray-900">Connection Activity Log</h3>
          </div>
          <span className="text-[10px] uppercase bg-gray-100 text-gray-500 px-2 py-0.5 rounded font-medium">
            Real-time Status Feed
          </span>
        </div>

        <div className="space-y-4 relative before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200">
          {timelineEvents.map(evt => (
            <div key={evt.id} className="flex gap-4 relative">

              {/* Event point icon/color */}
              <div className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 z-10 ${
                evt.type === 'success' ? 'bg-success-50 border-success-200 text-success-600' :
                evt.type === 'warning' ? 'bg-warning-50 border-warning-200 text-warning-600' :
                evt.type === 'error' ? 'bg-danger-50 border-danger-200 text-danger-600' :
                'bg-gray-100 border-gray-200 text-gray-500'
              }`}>
                {evt.type === 'success' ? <Check className="w-3.5 h-3.5" /> :
                 evt.type === 'warning' ? <AlertTriangle className="w-3.5 h-3.5" /> :
                 evt.type === 'error' ? <Ban className="w-3.5 h-3.5" /> :
                 <Clock className="w-3.5 h-3.5" />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="text-xs font-semibold text-gray-900">{evt.title}</p>
                  <span className="text-[10px] text-gray-500 shrink-0">{evt.time}</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{evt.description}</p>
              </div>

            </div>
          ))}
        </div>
      </div>

      {/* ─── Rename Modal Overlay ─── */}
      <AnimatePresence>
        {renameTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setRenameTarget(null)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative w-full max-w-sm bg-white border border-gray-200 rounded-xl p-5 shadow-2xl z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-sm font-semibold text-gray-900 mb-2">Rename Number</h3>
              <p className="text-xs text-gray-500 mb-4">Set a custom label to distinguish your sending number.</p>

              <input
                type="text"
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                placeholder="e.g. Sales Desk Line"
                className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-900 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 mb-4"
                autoFocus
              />

              <div className="flex justify-end gap-2 text-xs">
                <button
                  onClick={() => setRenameTarget(null)}
                  className="px-3 py-1.5 text-gray-500 hover:text-gray-700"
                >
                  Cancel
                </button>
                <button
                  onClick={() => saveFriendlyName(renameTarget.sid, renameTarget.name)}
                  className="px-4 py-1.5 bg-primary-600 text-white font-semibold rounded-lg hover:bg-primary-700"
                >
                  Save Label
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </main>
  );
}
