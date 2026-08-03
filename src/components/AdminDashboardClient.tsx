'use client';

import React, { useState, useEffect } from 'react';
import {
  Activity,
  Terminal,
  Server,
  Zap,
  ArrowRight,
  Database,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Shield
} from 'lucide-react';
import { UserTable } from '@/components/UserTable';
import { io } from 'socket.io-client';
import { useAuth } from '@clerk/nextjs';

interface TelemetryMetrics {
  redis: string;
  activeSessions: number;
  chromiumInstances: number;
  totalUsers: number;
  activeSubscriptions: number;
  memory: { rss: string; heapTotal: string; heapUsed: string };
  cpu: any;
  reputation?: Record<string, number>;
  throughput?: { campaignsPerMin: number; messagesPerMin: number };
  redisMemory?: string;
  eventLoopLagMs?: number;
}

interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export function AdminDashboardClient({ embedded = false }: { embedded?: boolean }) {
  const [metrics, setMetrics] = useState<TelemetryMetrics | null>(null);
  const [queueHealth, setQueueHealth] = useState<{ campaignQueue: QueueCounts; messageQueue: QueueCounts; stalledJobs: number } | null>(null);
  const [reconStatus, setReconStatus] = useState<any | null>(null);
  const [workersHealth, setWorkersHealth] = useState<any | null>(null);
  const [ledgerLogs, setLedgerLogs] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Triage States
  const [isFlushing, setIsFlushing] = useState(false);
  const [flushSuccess, setFlushSuccess] = useState(false);

  const { getToken, isLoaded, userId } = useAuth();

  useEffect(() => {
    if (!isLoaded || !userId) {
      if (isLoaded && !userId) setIsLoading(false);
      return;
    }

    // Initial fetch for static data like ledger
    fetchInitialData();

    let activeSocket: any = null;

    const initSocket = async () => {
      try {
        const token = await getToken();
        if (!token) return;

        const socket = io('http://localhost:3001', {
          auth: { token }
        });
        activeSocket = socket;

        // Subscribe to admin telemetry
        socket.emit('subscribe_admin_telemetry');

        socket.on('admin_telemetry_update', (data) => {
          if (data.metrics) setMetrics(data.metrics);
          if (data.queues) setQueueHealth(data.queues);
          if (data.reconciliation) setReconStatus(data.reconciliation);
          if (data.workers) setWorkersHealth(data.workers);
          setIsLoading(false);
        });

        socket.on('admin_alert', (alert) => {
          setAlerts(prev => [alert, ...prev].slice(0, 50));
        });

      } catch (err) {
        console.error('🛑 Socket connection failed in AdminDashboard:', err);
      }
    };

    initSocket();

    return () => {
      if (activeSocket) activeSocket.disconnect();
    };
  }, [isLoaded, userId, getToken]);

  const fetchInitialData = async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;
      const headers = { Authorization: `Bearer ${token}` };
      const ledgerRes = await fetch('/api-backend/admin/financials/ledger?limit=10', { headers });

      const contentType = ledgerRes.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const ledgerData = await ledgerRes.json();
        if (ledgerData.success && ledgerData.ledger) {
          setLedgerLogs(ledgerData.ledger);
        }
      } else {
        console.error('Expected JSON from admin ledger logs endpoint.');
      }
    } catch (err) {
      console.error('🛑 Failed to pull initial ledger:', err);
    }
  };

  const handleQueueFlush = async () => {
    setIsFlushing(true);
    setFlushSuccess(false);
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/admin/queues/flush', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFlushSuccess(true);
        setTimeout(() => setFlushSuccess(false), 3000);
      } else {
        alert(`Triage failed: ${data.error || 'Unknown error'}`);
      }
    } catch (err) {
      console.error('💥 Queue flush error:', err);
      alert('Network error triaging BullMQ clusters.');
    } finally {
      setIsFlushing(false);
    }
  };

  // Derive display values
  const activeSessions = metrics?.activeSessions ?? 0;
  const chromiumInstances = metrics?.chromiumInstances ?? 0;

  const campaignWaiting = queueHealth?.campaignQueue?.waiting ?? 0;
  const messageWaiting = queueHealth?.messageQueue?.waiting ?? 0;
  const queueBacklog = campaignWaiting + messageWaiting;

  const campaignFailed = queueHealth?.campaignQueue?.failed ?? 0;
  const messageFailed = queueHealth?.messageQueue?.failed ?? 0;
  const totalFailed = campaignFailed + messageFailed;

  const totalWorkers = (workersHealth?.activeWorkers?.campaignWorkers ?? 0) + (workersHealth?.activeWorkers?.messageWorkers ?? 0);
  const isRedisConnected = (metrics?.redis === 'connected');

  const anomaliesFound = reconStatus?.financial?.anomaliesFound ?? 0;

  const stalledJobs = queueHealth?.stalledJobs ?? 0;
  const eventLoopLag = metrics?.eventLoopLagMs ?? 0;
  const throughputMsg = metrics?.throughput?.messagesPerMin ?? 0;
  const heapUsed = metrics?.memory?.heapUsed ?? '0 MB';

  return (
    <div className={embedded ? '' : 'flex-1 ml-[240px] p-8 lg:p-10'}>

      {/* Header */}
      <header className="flex justify-between items-end border-b border-gray-200 pb-6 mb-8">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <div className={`w-2 h-2 rounded-full ${
              isRedisConnected ? 'bg-success-500' : 'bg-danger-500'
            }`}></div>
            <span className="text-xs font-medium text-gray-400">
              System status: {isRedisConnected ? 'Operational' : 'Redis disconnected'}
            </span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-gray-900">Telemetry dashboard</h2>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-xs font-medium text-gray-500 flex items-center gap-2 bg-white px-3 py-1.5 border border-gray-200 rounded-lg shadow-xs">
            <span className="w-1.5 h-1.5 rounded-full bg-success-500 animate-pulse"></span>
            <span>Live telemetry streaming</span>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-40 gap-3">
          <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
          <span className="text-sm text-gray-500">Initializing telemetry…</span>
        </div>
      ) : (
        <>
          {/* Telemetry Grid: INFRASTRUCTURE */}
          <div id="system-health" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            <TelemetryPanel
              label="Global profiles"
              value={metrics?.totalUsers ?? 0}
              trend={`Active subs: ${metrics?.activeSubscriptions ?? 0}`}
              status="healthy"
              icon={Zap}
            />
            <TelemetryPanel
              label="Active WA sessions"
              value={activeSessions}
              trend={`Chromium: ${chromiumInstances}`}
              status="healthy"
              icon={Server}
            />
            <TelemetryPanel
              label="Active workers"
              value={`${totalWorkers} live`}
              trend={isRedisConnected ? "Redis connection stable" : "Redis disconnected"}
              status={isRedisConnected ? "healthy" : "danger"}
              icon={Database}
            />
            <TelemetryPanel
              label="Queue backlog"
              value={queueBacklog.toLocaleString()}
              trend={`Failed jobs: ${totalFailed}`}
              status={queueBacklog > 50 ? "warning" : "healthy"}
              icon={Activity}
            />
          </div>

          {/* Telemetry Grid: REPUTATION ENGINE */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <TelemetryPanel
              label="Trusted / active"
              value={(metrics?.reputation?.TRUSTED ?? 0) + (metrics?.reputation?.ACTIVE ?? 0)}
              trend="Optimal throughput"
              status="healthy"
              icon={CheckCircle2}
            />
            <TelemetryPanel
              label="Warming up"
              value={metrics?.reputation?.WARMUP ?? 0}
              trend="Daily caps enforced"
              status="warning"
              icon={Zap}
            />
            <TelemetryPanel
              label="Degraded sessions"
              value={metrics?.reputation?.DEGRADED ?? 0}
              trend="2x delay penalty"
              status="warning"
              icon={AlertTriangle}
            />
            <TelemetryPanel
              label="Dangerous / banned"
              value={(metrics?.reputation?.DANGEROUS ?? 0) + (metrics?.reputation?.BANNED ?? 0) + (metrics?.reputation?.RESTRICTED ?? 0)}
              trend="Circuit breakers tripped"
              status={((metrics?.reputation?.DANGEROUS ?? 0) + (metrics?.reputation?.RESTRICTED ?? 0)) > 0 ? "danger" : "healthy"}
              icon={AlertTriangle}
            />
          </div>

          {/* Telemetry Grid: QUEUE ORCHESTRATION & FLEET HEALTH */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
             <TelemetryPanel
              label="Fleet throughput"
              value={`${throughputMsg}/min`}
              trend={`Campaigns: ${metrics?.throughput?.campaignsPerMin ?? 0}/min`}
              status="healthy"
              icon={Activity}
            />
            <TelemetryPanel
              label="Stalled jobs"
              value={stalledJobs}
              trend="Recovered by BullMQ"
              status={stalledJobs > 5 ? "danger" : (stalledJobs > 0 ? "warning" : "healthy")}
              icon={AlertTriangle}
            />
             <TelemetryPanel
              label="Event loop lag"
              value={`${eventLoopLag} ms`}
              trend="Worker CPU pressure"
              status={eventLoopLag > 100 ? "danger" : (eventLoopLag > 50 ? "warning" : "healthy")}
              icon={Terminal}
            />
             <TelemetryPanel
              label="Memory footprint"
              value={heapUsed}
              trend={`Redis RAM: ${metrics?.redisMemory || 'Unknown'}`}
              status="healthy"
              icon={Database}
            />
          </div>

          {/* Main Content Split */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Left Column: Data Tables */}
            <div id="tenant-management" className="lg:col-span-2 space-y-6">
              <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-gray-400" />
                    Active database workloads
                  </h3>
                </div>
                <div className="p-0">
                  <UserTable />
                </div>
              </div>
            </div>

            {/* Right Column: Live Activity Stream */}
            <div className="space-y-6">
              <div id="financial-ledger" className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden flex flex-col h-[420px]">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">Live ledger logs</h3>
                  <span className="flex h-2 w-2 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-success-500"></span>
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed space-y-3">
                  {ledgerLogs.length === 0 ? (
                    <div className="text-gray-400 text-center pt-20 text-sm">No log trails captured</div>
                  ) : (
                    ledgerLogs.map((log) => {
                      const timeStr = new Date(log.created_at).toLocaleTimeString('en-US', { hour12: false });
                      const isPositive = log.amount > 0;
                      return (
                        <div key={log.id} className="flex items-start gap-3 p-3 bg-gray-50 border border-gray-100 rounded-lg hover:border-gray-200 transition-colors">
                          <span className="text-xs text-gray-400 shrink-0 mt-0.5">{timeStr}</span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium bg-primary-50 text-primary-700">Ledger</span>
                              <span className={`font-mono text-sm font-medium ${isPositive ? 'text-success-600' : 'text-gray-500'}`}>
                                {isPositive ? '+' : ''}{log.amount} CR
                              </span>
                            </div>
                            <p className="text-sm text-gray-600 truncate mt-1">{log.description}</p>
                            <span className="text-xs text-gray-400 font-mono">Profile {log.profile_id.slice(0,6)}…</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Infrastructure Alerts Feed */}
              <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden flex flex-col h-[320px]">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-danger-500" />
                    Live infrastructure alerts
                  </h3>
                </div>

                <div className="flex-1 overflow-y-auto p-4 text-sm leading-relaxed space-y-3">
                  {alerts.length === 0 ? (
                    <div className="text-gray-400 text-center pt-10 text-sm">No active incidents</div>
                  ) : (
                    alerts.map((alert, i) => {
                      const timeStr = new Date(alert.timestamp).toLocaleTimeString('en-US', { hour12: false });
                      const isCritical = alert.type === 'circuit_breaker_tripped';
                      return (
                        <div key={i} className="flex gap-2.5 items-start p-3 rounded-lg bg-gray-50 border border-gray-100">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${isCritical ? 'bg-danger-500' : 'bg-warning-500'}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-xs text-gray-400">{timeStr}</span>
                              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                isCritical ? 'bg-danger-50 text-danger-700' : 'bg-warning-50 text-warning-700'
                              }`}>
                                {isCritical ? 'Critical' : 'Warning'}
                              </span>
                            </div>
                            <p className="text-sm text-gray-600">
                              {alert.type} — Profile: {alert.profileId?.slice(0,6)}…
                              <span className="text-gray-400 ml-1">({alert.payload?.message || alert.payload?.sessionId})</span>
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Quick Action / Triage */}
              <button
                onClick={isFlushing ? undefined : handleQueueFlush}
                disabled={isFlushing}
                className="w-full bg-white border border-gray-200 hover:border-primary-300 hover:shadow-sm rounded-xl p-5 text-left group cursor-pointer transition-all duration-200 shadow-xs"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-gray-900 mb-1 text-sm">Queue triage</h3>
                    <p className="text-gray-500 text-sm leading-relaxed">
                      Wipes processed completed lists and flushes dead-letter queues. Resolves backlog backpressure.
                    </p>
                  </div>
                  {isFlushing && <Loader2 className="w-4 h-4 text-primary-600 animate-spin shrink-0" />}
                  {flushSuccess && <CheckCircle2 className="w-4 h-4 text-success-500 shrink-0" />}
                </div>

                <div className="flex items-center gap-2 text-sm font-medium text-primary-600 group-hover:text-primary-700 transition-colors mt-4">
                  <span>{isFlushing ? 'Triaging clusters…' : flushSuccess ? 'Flush complete' : 'Execute flush'}</span>
                  {!isFlushing && !flushSuccess && <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />}
                </div>
              </button>
            </div>

          </div>
        </>
      )}
    </div>
  );
}

// ── Supporting Components ──────────────────────────────────────────────────

function TelemetryPanel({ label, value, trend, status, icon: Icon }: any) {
  const statusBadge: Record<string, string> = {
    healthy: 'text-success-600',
    warning: 'text-warning-600',
    danger:  'text-danger-600',
  };

  return (
    <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs flex flex-col justify-between hover:shadow-sm transition-all duration-200">
      <div className="flex justify-between items-start mb-4">
        <span className="text-sm font-medium text-gray-500">{label}</span>
        <Icon className="w-4 h-4 text-gray-400" />
      </div>
      <div className="flex items-end justify-between">
        <span className="text-xl font-semibold tracking-tight text-gray-900">{value}</span>
        <span className={`text-xs font-medium ${statusBadge[status as keyof typeof statusBadge] || 'text-gray-400'}`}>
          {trend}
        </span>
      </div>
    </div>
  );
}
