'use client';

import React, { useState, useEffect } from 'react';
import {
  Users,
  Server,
  Activity,
  TrendingUp,
  ArrowRight,
  Loader2,
  AlertCircle,
  CheckCircle,
  HelpCircle,
  CreditCard,
  MessageSquare,
  ShieldAlert,
  ArrowUpRight
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';

interface TelemetryMetrics {
  redis: string;
  activeSessions: number;
  chromiumInstances: number;
  totalUsers: number;
  activeSubscriptions: number;
  memory?: { rss: string; heapTotal: string; heapUsed: string };
  cpu?: any;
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

interface TelemetryUpdate {
  metrics: TelemetryMetrics;
  queues: {
    campaignQueue: QueueCounts;
    messageQueue: QueueCounts;
    stalledJobs: number;
  };
  reconciliation: {
    queue: { lastRun: string | null; errors: string[] };
    financial: { lastRun: string | null; anomaliesFound: number };
  };
  workers: {
    activeWorkers: {
      campaignWorkers: number;
      messageWorkers: number;
    }
  };
}

interface LedgerLog {
  id: string;
  profile_id: string;
  amount: number;
  description: string;
  created_at: string;
}

export function AdminOverviewClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [data, setData] = useState<TelemetryUpdate | null>({
    metrics: {
      redis: 'connected',
      activeSessions: 0,
      chromiumInstances: 0,
      totalUsers: 0,
      activeSubscriptions: 0,
      throughput: { campaignsPerMin: 0, messagesPerMin: 0 }
    },
    queues: {
      campaignQueue: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
      messageQueue: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 },
      stalledJobs: 0
    },
    reconciliation: {
      queue: { lastRun: null, errors: [] },
      financial: { lastRun: null, anomaliesFound: 0 }
    },
    workers: {
      activeWorkers: { campaignWorkers: 0, messageWorkers: 0 }
    }
  });
  const [ledgerLogs, setLedgerLogs] = useState<LedgerLog[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [recentUsers, setRecentUsers] = useState<any[]>([]);

  useEffect(() => {
    if (!isLoaded || !userId) {
      if (isLoaded && !userId) setIsLoading(false);
      return;
    }

    fetchInitialData();

    let socket: Socket;
    const initSocket = async () => {
      try {
        const token = await getToken();
        if (!token) return;

        socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
          auth: { token }
        });

        socket.emit('subscribe_admin_telemetry');

        socket.on('admin_telemetry_update', (update: TelemetryUpdate) => {
          setData(update);
          setIsLoading(false);
        });

        socket.on('admin_alert', (alert) => {
          setAlerts(prev => [alert, ...prev].slice(0, 10));
        });
      } catch (err) {
        console.error('🛑 Failed to initialize dashboard socket:', err);
      }
    };

    initSocket();

    return () => {
      socket?.disconnect();
    };
  }, [isLoaded, userId, getToken]);

  const fetchInitialData = async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;
      const headers = { Authorization: `Bearer ${token}` };

      const [ledgerRes, usersRes] = await Promise.all([
        fetch('/api-backend/admin/financials/ledger?limit=5', { headers }),
        fetch('/api-backend/admin/users', { headers })
      ]);

      const ledgerContentType = ledgerRes.headers.get("content-type");
      const usersContentType = usersRes.headers.get("content-type");

      if (ledgerContentType?.includes("application/json") && usersContentType?.includes("application/json")) {
        const ledgerData = await ledgerRes.json();
        if (ledgerData.success && ledgerData.ledger) {
          setLedgerLogs(ledgerData.ledger);
        }

        const usersData = await usersRes.json();
        if (usersData.success && usersData.users) {
          const sorted = [...usersData.users]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 4);
          setRecentUsers(sorted);
        }
      } else {
        console.error('Non-JSON response from overview endpoints.');
      }
    } catch (err) {
      console.error('🛑 Failed to pull initial overview data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Derive Business Insights & Translated Language
  const isRedisConnected = data?.metrics?.redis === 'connected';
  const totalUsers = data?.metrics?.totalUsers ?? 0;
  const activeSubs = data?.metrics?.activeSubscriptions ?? 0;
  const activeSessions = data?.metrics?.activeSessions ?? 0;
  const backlog = (data?.queues?.campaignQueue?.waiting ?? 0) + (data?.queues?.messageQueue?.waiting ?? 0);
  const throughput = data?.metrics?.throughput?.messagesPerMin ?? 0;

  // Reputation ratings
  const degradedSessions = data?.metrics?.reputation?.DEGRADED ?? 0;
  const bannedSessions = (data?.metrics?.reputation?.DANGEROUS ?? 0) + (data?.metrics?.reputation?.BANNED ?? 0);
  const totalAtRisk = degradedSessions + bannedSessions;

  // Dispatch Delay translation
  const estimatedDelayMin = backlog > 0 ? Math.max(1, Math.round(backlog / 300)) : 0;

  // Anomalies
  const anomaliesCount = data?.reconciliation?.financial?.anomaliesFound ?? 0;

  // Insight Generator
  const getInsightBanner = () => {
    if (!isRedisConnected) {
      return {
        severity: 'critical' as const,
        message: 'Platform Disconnected: Redis connection has dropped. Delivery fleets and queue dispatchers are suspended until connection is restored.',
        cta: 'Check queue health',
        href: '/admin/queues'
      };
    }
    if (totalAtRisk > 0) {
      return {
        severity: 'warning' as const,
        message: `${totalAtRisk} customer sending numbers are currently at elevated WhatsApp restriction risk. Intervene now to prevent delivery blocks.`,
        cta: 'Review WhatsApp nodes',
        href: '/admin/sessions'
      };
    }
    if (backlog > 200) {
      return {
        severity: 'info' as const,
        message: `Campaign dispatches are currently delayed by approximately ${estimatedDelayMin} minutes due to high request volume.`,
        cta: 'Manage dispatch queue',
        href: '/admin/queues'
      };
    }
    if (anomaliesCount > 0) {
      return {
        severity: 'warning' as const,
        message: `Financial audit detected ${anomaliesCount} ledger anomalies today. Please review the financial transaction ledger.`,
        cta: 'Verify financials',
        href: '/admin/ledger'
      };
    }
    return {
      severity: 'healthy' as const,
      message: `System fully operational. Current delivery success rate is optimal, dispatching ${throughput} messages/minute with minimal latency.`,
      cta: 'View performance',
      href: '/admin/queues'
    };
  };

  const banner = getInsightBanner();

  // Create active interventions suggestions
  const getInterventions = () => {
    const list = [];
    if (!isRedisConnected) {
      list.push({
        id: 'redis',
        title: 'Redis connection offline',
        desc: 'All message dispatch and queue operations are frozen. Verify your Redis host credentials or network availability.',
        action: 'View infrastructure logs',
        href: '/admin/queues',
        priority: 'critical'
      });
    }
    if (totalAtRisk > 0) {
      list.push({
        id: 'reputation',
        title: 'Elevated ban risk on sending numbers',
        desc: `${totalAtRisk} active WhatsApp nodes are degraded or marked dangerous due to recipient reports. Consider pausing active campaigns for these numbers.`,
        action: 'Cycle sending nodes',
        href: '/admin/sessions',
        priority: 'high'
      });
    }
    if (anomaliesCount > 0) {
      list.push({
        id: 'financial',
        title: 'Ledger out-of-sync detected',
        desc: `${anomaliesCount} customer accounts show mismatched credit reserves versus actual campaigns executed. Run financial reconciliation.`,
        action: 'Verify billing ledger',
        href: '/admin/ledger',
        priority: 'high'
      });
    }
    if (backlog > 500) {
      list.push({
        id: 'backlog',
        title: 'Dispatch queue backpressure',
        desc: `Queue backlog is at ${backlog} messages. Workers are performing at full capacity. You may trigger queue triage flush to prune completed jobs.`,
        action: 'Triage dispatch queue',
        href: '/admin/queues',
        priority: 'medium'
      });
    }

    // Default suggestions if system is perfectly clean
    if (list.length === 0) {
      list.push({
        id: 'reputation-warmup',
        title: 'Optimizing node connection stability',
        desc: 'All message routes are processing normally. Review nodes under warmup to adjust their message rate caps dynamically.',
        action: 'Configure sending nodes',
        href: '/admin/sessions',
        priority: 'info'
      });
      list.push({
        id: 'billing-audit',
        title: 'Daily financial sync safe',
        desc: 'Supabase atomic accounting checks matched all campaign credit transactions. Check ledger sync status.',
        action: 'Check financial records',
        href: '/admin/ledger',
        priority: 'info'
      });
    }
    return list;
  };

  const interventions = getInterventions();

  return (
    <div className="p-8 lg:p-10 max-w-7xl mx-auto space-y-8">

      {/* Page Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end pb-6 border-b border-gray-200 gap-4">
        <div>
          <p className="text-xs font-medium text-gray-400 mb-1">
            Admin overview
          </p>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Executive overview</h1>
          <p className="text-sm text-gray-500 mt-1">
            Global system health, customer accounts growth, and transactional health indicators.
          </p>
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-medium text-gray-500 shadow-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-success-500 animate-pulse" />
          <span>Realtime connected</span>
        </div>
      </header>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-40 gap-3">
          <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
          <span className="text-sm text-gray-500">Loading executive insights…</span>
        </div>
      ) : (
        <>
          {/* Contextual Insight Banner */}
          <div className={`p-4 rounded-xl border flex items-start sm:items-center justify-between gap-4 transition-all duration-300 ${
            banner.severity === 'critical' ? 'bg-danger-50 border-danger-200 text-danger-700' :
            banner.severity === 'warning' ? 'bg-warning-50 border-warning-200 text-warning-700' :
            banner.severity === 'info' ? 'bg-primary-50 border-primary-200 text-primary-700' :
            'bg-success-50 border-success-200 text-success-700'
          }`}>
            <div className="flex items-start sm:items-center gap-3">
              {banner.severity === 'critical' || banner.severity === 'warning' ? (
                <ShieldAlert className={`w-5 h-5 mt-0.5 sm:mt-0 shrink-0 ${
                  banner.severity === 'critical' ? 'text-danger-500' : 'text-warning-500'
                }`} />
              ) : (
                <CheckCircle className={`w-5 h-5 mt-0.5 sm:mt-0 shrink-0 ${
                  banner.severity === 'info' ? 'text-primary-500' : 'text-success-500'
                }`} />
              )}
              <span className="text-sm leading-relaxed">{banner.message}</span>
            </div>
            <a
              href={banner.href}
              className={`text-sm font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                banner.severity === 'critical' ? 'text-danger-600 hover:text-danger-700' :
                banner.severity === 'warning' ? 'text-warning-600 hover:text-warning-700' :
                banner.severity === 'info' ? 'text-primary-600 hover:text-primary-700' :
                'text-success-600 hover:text-success-700'
              }`}
            >
              <span>{banner.cta}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Business KPIs Summary Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            <KPIBlock
              label="Active accounts"
              value={totalUsers}
              secondaryText={`${activeSubs} paying subscriptions`}
              icon={Users}
              trend="Customer Growth"
            />
            <KPIBlock
              label="WhatsApp dispatch nodes"
              value={`${activeSessions} Connected`}
              secondaryText={totalAtRisk > 0 ? `${totalAtRisk} numbers at ban risk` : 'All connections stable'}
              icon={Server}
              trend={totalAtRisk > 0 ? 'warning' : 'healthy'}
            />
            <KPIBlock
              label="Dispatch queue load"
              value={backlog.toLocaleString()}
              secondaryText={backlog > 0 ? `Est. delivery delay: ~${estimatedDelayMin} min` : 'No backlog'}
              icon={Activity}
              trend={backlog > 200 ? 'warning' : 'healthy'}
            />
            <KPIBlock
              label="Message dispatch rate"
              value={`${throughput}/min`}
              secondaryText="Platform sending velocity"
              icon={TrendingUp}
              trend="healthy"
            />
          </div>

          {/* Main Layout Split */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Left Hand: Active Interventions & Customer Activities (2/3 width) */}
            <div className="lg:col-span-2 space-y-6">

              {/* Operator Interventions Section */}
              <section className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">Required operations actions</h3>
                  <p className="text-sm text-gray-500 mt-1">Suggested steps based on automated system analysis.</p>
                </div>

                <div className="space-y-3">
                  {interventions.map((item) => (
                    <div key={item.id} className="p-4 bg-gray-50 border border-gray-100 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full ${
                            item.priority === 'critical' ? 'bg-danger-500' :
                            item.priority === 'high' ? 'bg-warning-500' :
                            item.priority === 'medium' ? 'bg-warning-400' : 'bg-primary-400'
                          }`} />
                          <h4 className="text-sm font-semibold text-gray-900">{item.title}</h4>
                        </div>
                        <p className="text-sm text-gray-500 pl-3.5 leading-relaxed">{item.desc}</p>
                      </div>
                      <a
                        href={item.href}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-300 hover:border-gray-400 hover:bg-gray-50 rounded-lg text-sm font-medium text-gray-700 transition-colors shrink-0 self-start sm:self-center shadow-xs"
                      >
                        <span>{item.action}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))}
                </div>
              </section>

              {/* Recent Customer Accounts Overview */}
              <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">Recent user onboarding</h3>
                    <p className="text-sm text-gray-500 mt-1">Latest tenant profiles registered in the system database.</p>
                  </div>
                  <a
                    href="/admin/users"
                    className="text-sm text-primary-600 hover:text-primary-700 font-medium inline-flex items-center gap-1.5"
                  >
                    <span>Manage all accounts</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="overflow-x-auto">
                  {recentUsers.length === 0 ? (
                    <div className="py-10 text-center text-sm text-gray-400">
                      No customer account records found.
                    </div>
                  ) : (
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="bg-gray-50 text-gray-500 border-b border-gray-100 text-xs font-medium">
                          <th className="px-6 py-3">Customer</th>
                          <th className="px-6 py-3">Credits</th>
                          <th className="px-6 py-3">Role</th>
                          <th className="px-6 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {recentUsers.map((user) => (
                          <tr key={user.id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-6 py-3.5">
                              <div className="flex items-center gap-3">
                                <div className="w-7 h-7 rounded-full bg-primary-50 border border-primary-100 text-primary-600 flex items-center justify-center font-semibold text-xs">
                                  {user.full_name?.charAt(0) || 'U'}
                                </div>
                                <div>
                                  <div className="font-medium text-gray-900">{user.full_name || 'Anonymous User'}</div>
                                  <div className="text-xs text-gray-400 mt-0.5">{user.email || 'No email info'}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-3.5">
                              <span className={`font-mono text-sm font-medium ${
                                user.credits > 100 ? 'text-success-600' : 'text-warning-600'
                              }`}>
                                {user.credits.toLocaleString()} CR
                              </span>
                            </td>
                            <td className="px-6 py-3.5">
                              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                user.role === 'admin'
                                  ? 'bg-danger-50 text-danger-700'
                                  : 'bg-gray-100 text-gray-600'
                              }`}>
                                {user.role}
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <a
                                href={`/admin/users?search=${user.email}`}
                                className="inline-flex items-center gap-1 text-primary-600 hover:text-primary-700 font-medium text-sm"
                              >
                                <span>Support</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>

            </div>

            {/* Right Hand: Financial & Incident Streams (1/3 width) */}
            <div className="space-y-6">

              {/* Financial Sync Status */}
              <section className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col h-[320px]">
                <div className="border-b border-gray-100 pb-3 mb-4 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-gray-400" />
                    Billing reconciliation
                  </h3>
                  <a href="/admin/ledger" className="text-xs text-primary-600 hover:text-primary-700 font-medium">
                    View ledger
                  </a>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {ledgerLogs.length === 0 ? (
                    <div className="text-gray-400 text-center py-10 text-sm">No billing logs detected.</div>
                  ) : (
                    ledgerLogs.map((log) => {
                      const date = new Date(log.created_at);
                      const isPositive = log.amount > 0;
                      return (
                        <div key={log.id} className="p-3 bg-gray-50 border border-gray-100 rounded-lg space-y-1 hover:border-gray-200 transition-colors">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-gray-400">{date.toLocaleTimeString('en-US', { hour12: false })}</span>
                            <span className={`font-semibold font-mono ${isPositive ? 'text-success-600' : 'text-gray-500'}`}>
                              {isPositive ? '+' : ''}{log.amount} Credits
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 truncate">{log.description}</p>
                          <div className="text-xs text-gray-400 font-mono">Profile: {log.profile_id.slice(0, 8)}…</div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Incidents timeline */}
              <section className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col h-[320px]">
                <div className="border-b border-gray-100 pb-3 mb-4 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-danger-500" />
                    Operational incidents
                  </h3>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-sm">
                  {alerts.length === 0 ? (
                    <div className="text-gray-400 text-center py-10 text-sm">No anomalies reported.</div>
                  ) : (
                    alerts.map((alert, i) => {
                      const date = new Date(alert.timestamp);
                      const isCritical = alert.type === 'circuit_breaker_tripped' || alert.type?.includes('error') || alert.type?.includes('failed');
                      return (
                        <div key={i} className="flex gap-2.5 items-start p-3 rounded-lg bg-gray-50 border border-gray-100">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${isCritical ? 'bg-danger-500' : 'bg-warning-500'}`} />
                          <div className="flex-1 space-y-0.5">
                            <div className="flex justify-between items-center text-xs text-gray-400">
                              <span>{date.toLocaleTimeString()}</span>
                              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                isCritical ? 'bg-danger-50 text-danger-700' : 'bg-warning-50 text-warning-700'
                              }`}>
                                {isCritical ? 'Critical' : 'Warning'}
                              </span>
                            </div>
                            <p className="text-gray-600 leading-normal text-sm">
                              {alert.type} — {alert.payload?.message || alert.payload?.sessionId || 'Platform intervention triggered'}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>

            </div>

          </div>
        </>
      )}

    </div>
  );
}

// ── KPIBlock Helper ──────────────────────────────────────────────────────────

interface KPIBlockProps {
  label: string;
  value: string | number;
  secondaryText: string;
  icon: any;
  trend: 'healthy' | 'warning' | 'danger' | string;
}

function KPIBlock({ label, value, secondaryText, icon: Icon, trend }: KPIBlockProps) {
  const isStatus = ['healthy', 'warning', 'danger'].includes(trend);

  const statusBadge: Record<string, { className: string; label: string }> = {
    healthy: { className: 'bg-success-50 text-success-700', label: 'Normal' },
    warning: { className: 'bg-warning-50 text-warning-700', label: 'Degraded' },
    danger:  { className: 'bg-danger-50 text-danger-700', label: 'Risk' },
  };

  return (
    <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs flex flex-col justify-between hover:shadow-sm transition-all duration-200">
      <div className="flex justify-between items-start mb-3">
        <span className="text-sm font-medium text-gray-500">{label}</span>
        <Icon className="w-4 h-4 text-gray-400" />
      </div>

      <div className="space-y-1">
        <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{value}</span>
        <div className="flex items-center justify-between gap-2 mt-1">
          <span className="text-xs text-gray-400 truncate">{secondaryText}</span>
          {!isStatus ? (
            <span className="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium bg-primary-50 text-primary-700">
              {trend}
            </span>
          ) : (
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
              statusBadge[trend as keyof typeof statusBadge].className
            }`}>
              {statusBadge[trend as keyof typeof statusBadge].label}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
