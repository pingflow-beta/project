'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  ShieldAlert,
  Zap,
  AlertTriangle,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Lock,
  Copy,
  CheckCircle,
  HelpCircle,
  Clock
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';

interface Profile {
  full_name: string;
  email: string;
}

interface SessionReputation {
  session_id: string;
  profile_id: string;
  status: 'WARMUP' | 'ACTIVE' | 'RESTRICTED' | 'BANNED' | 'TRUSTED' | 'DEGRADED';
  total_sent: number;
  total_failed: number;
  disconnect_count: number;
  first_connected_at: string;
  last_connected_at: string;
  profiles?: Profile;

  // Computed fields from API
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

export function AdminSessionsClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [sessions, setSessions] = useState<SessionReputation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modal Cooldown trigger
  const [selectedSession, setSelectedSession] = useState<SessionReputation | null>(null);
  const [cooldownReason, setCooldownReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState('');

  const fetchSessions = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;

      const res = await fetch('/api-backend/admin/sessions/health', {
        headers: { Authorization: `Bearer ${token}` }
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data.success && data.sessions) {
          setSessions(data.sessions);
        }
      } else {
        const text = await res.text();
        console.error('Expected JSON from /admin/sessions/health, got:', text.substring(0, 100));
      }
    } catch (err) {
      console.error('🛑 Failed to retrieve session health details:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getToken, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchSessions();
    } else if (isLoaded && !userId) {
      setIsLoading(false);
    }
  }, [isLoaded, userId, fetchSessions]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCooldown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession) return;

    setIsSubmitting(true);
    const endpoint = `/api-backend/admin/sessions/${selectedSession.session_id}/cooldown`;
    const body = {
      profileId: selectedSession.profile_id,
      reason: cooldownReason || 'Admin manually enforced cooldown quarantine'
    };

    try {
      const token = await getToken();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        await fetchSessions();
        setSelectedSession(null);
        setCooldownReason('');
        setSuccessMsg(`Session ${selectedSession.session_id.slice(0, 10)}... placed on 24h cooldown.`);
        setTimeout(() => setSuccessMsg(''), 4500);
      } else {
        alert(`Failed to restrict session: ${data.error || 'System error'}`);
      }
    } catch (err) {
      console.error('🛑 Cooldown action failed:', err);
      alert('Network failure executing cooldown command.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredSessions = sessions.filter(s => {
    const query = searchQuery.toLowerCase();
    const statusMatch = statusFilter === 'ALL' || s.status === statusFilter || s.throughputLabel.toUpperCase().includes(statusFilter);
    const searchMatch =
      s.session_id.toLowerCase().includes(query) ||
      (s.profiles?.full_name || '').toLowerCase().includes(query) ||
      (s.profiles?.email || '').toLowerCase().includes(query) ||
      s.status.toLowerCase().includes(query) ||
      s.throughputLabel.toLowerCase().includes(query);
    return statusMatch && searchMatch;
  });

  // KPI aggregates
  const totalCount = sessions.length;
  const restrictedCount = sessions.filter(s => s.status === 'RESTRICTED').length;
  const activeCount = sessions.filter(s => s.status === 'ACTIVE' || s.status === 'TRUSTED').length;
  const highRiskCount = sessions.filter(s => s.survivabilityScore < 50).length;

  const getSurvivabilityBadge = (score: number) => {
    if (score >= 80) return 'bg-success-50 text-success-700';
    if (score >= 50) return 'bg-warning-50 text-warning-700';
    return 'bg-danger-50 text-danger-700';
  };

  const getProgressColor = (score: number) => {
    if (score >= 80) return 'bg-success-500';
    if (score >= 50) return 'bg-warning-500';
    return 'bg-danger-500';
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">

      {/* Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Sessions</h1>
          <p className="text-sm text-gray-500 mt-1">
            Monitor WhatsApp session health, warmup status, and enforce cooldowns.
          </p>
        </div>
        <button
          onClick={() => { setIsLoading(true); fetchSessions(); }}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm font-medium transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Success Notification */}
      {successMsg && (
        <div className="p-4 rounded-xl bg-success-50 border border-success-200 text-success-700 text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-success-500 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Overview stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Total sessions</span>
          <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{totalCount}</span>
          <span className="text-xs text-gray-400 mt-1 block">All connected WhatsApp sessions</span>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Active</span>
          <span className="text-2xl font-semibold tracking-tight text-success-600 block">{activeCount}</span>
          <span className="text-xs text-gray-400 mt-1 block">Fully warmed with no throttling</span>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Restricted</span>
          <span className="text-2xl font-semibold tracking-tight text-warning-600 block">{restrictedCount}</span>
          <span className="text-xs text-gray-400 mt-1 block">Temporarily rate-limited sessions</span>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">High risk</span>
          <span className="text-2xl font-semibold tracking-tight text-danger-600 block">{highRiskCount}</span>
          <span className="text-xs text-gray-400 mt-1 block">Elevated failure rates (&gt;15%)</span>
        </div>
      </div>

      {/* Directory section */}
      <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">

        {/* Actions bar */}
        <div className="p-5 border-b border-gray-100 flex flex-col md:flex-row justify-between items-center gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Session directory</h3>
            <p className="text-xs text-gray-500 mt-0.5">View health scores, warmup stages, and apply cooldowns.</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white border border-gray-300 rounded-lg text-sm text-gray-700 px-3.5 py-2.5 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="WARMUP">Warmup</option>
              <option value="RESTRICTED">Restricted</option>
              <option value="DEGRADED">Degraded</option>
            </select>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search sessions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Node Table */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <Loader2 className="w-6 h-6 text-primary-500 animate-spin" />
              <span className="text-sm text-gray-400">Loading sessions...</span>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="py-20 text-center text-sm text-gray-400">
              No matching sessions found.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Session ID</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Owner</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Age / Warmup</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Failures</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Health score</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Throughput</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredSessions.map((sec) => {
                  const totalAttempts = sec.total_sent + sec.total_failed;
                  const successRate = totalAttempts > 0
                    ? Math.round((sec.total_sent / totalAttempts) * 100)
                    : 100;

                  return (
                    <tr key={sec.session_id} className="hover:bg-gray-50/50 transition-colors">

                      <td className="px-6 py-4">
                        <button
                          onClick={() => copyToClipboard(sec.session_id)}
                          className="font-mono text-xs text-gray-600 hover:text-gray-900 transition-colors"
                        >
                          {sec.session_id.slice(0, 12)}...
                        </button>
                      </td>

                      <td className="px-6 py-4">
                        {sec.profiles ? (
                          <div>
                            <div className="font-medium text-gray-900">{sec.profiles.full_name || 'Unknown'}</div>
                            <div className="text-xs text-gray-400 mt-0.5">{sec.profiles.email}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400 text-sm italic">System</span>
                        )}
                      </td>

                      <td className="px-6 py-4 text-sm text-gray-600">
                        <div>
                          <div>{sec.daysActive} day{sec.daysActive > 1 ? 's' : ''}</div>
                          {sec.isWarmupPhase && (
                            <span className="inline-flex rounded-full px-2 py-0.5 text-xs font-medium bg-warning-50 text-warning-700 mt-1">
                              Warmup: {sec.warmupStage} ({sec.safeRemaining} left)
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-6 py-4 text-sm">
                        <div className="text-gray-600">
                          Failure rate: <span className={sec.failureRate > 15 ? 'text-danger-600 font-semibold' : 'text-gray-500'}>{sec.failureRate}%</span>
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">
                          {sec.disconnect_count || 0} disconnects
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div className="w-28 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-gray-400">Score</span>
                            <span className="font-semibold text-gray-900 font-mono">{sec.survivabilityScore}/100</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${getProgressColor(sec.survivabilityScore)}`}
                              style={{ width: `${sec.survivabilityScore}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div>
                          <span className="text-sm font-medium text-gray-900">{sec.throughputLabel}</span>
                          <span className="text-xs text-gray-400 block font-mono">{sec.throughputMultiplier}x</span>
                        </div>
                      </td>

                      <td className="px-6 py-4 text-right">
                        {sec.status === 'RESTRICTED' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-gray-400 italic">
                            <Clock className="w-3.5 h-3.5" />
                            Quarantined
                          </span>
                        ) : (
                          <button
                            onClick={() => setSelectedSession(sec)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition-colors"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>Cooldown</span>
                          </button>
                        )}
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Cooldown Dialog Modal */}
      {selectedSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl overflow-hidden">

            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
              <div>
                <h2 className="text-base font-semibold text-gray-900">Enforce cooldown</h2>
                <p className="text-xs text-gray-500 mt-0.5">Place session on a 24-hour restriction</p>
              </div>
              <button
                onClick={() => setSelectedSession(null)}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>

            {/* Warning block */}
            <div className="mx-6 mt-5 p-3 bg-warning-50 border border-warning-200 rounded-lg text-sm text-warning-700 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-warning-500 mt-0.5" />
              <span>
                This will halt all active campaigns using session <strong className="font-mono">{selectedSession.session_id.slice(0, 10)}...</strong> and lock it out of dispatch operations for 24 hours.
              </span>
            </div>

            {/* Form */}
            <form onSubmit={handleCooldown} className="p-6 space-y-4">

              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-600 space-y-1">
                <div>Session: <strong className="text-gray-900 font-mono">{selectedSession.session_id.slice(0, 20)}...</strong></div>
                <div>Owner: <strong className="text-gray-900">{selectedSession.profiles?.full_name || 'Unknown'}</strong></div>
                <div>Health score: <strong className="text-gray-900">{selectedSession.survivabilityScore}/100</strong></div>
              </div>

              {/* Reason */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Reason</label>
                <textarea
                  value={cooldownReason}
                  onChange={(e) => setCooldownReason(e.target.value)}
                  placeholder="Explain why this session is being placed on cooldown..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors resize-none"
                  required
                />
              </div>

              {/* Action buttons */}
              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  className="flex-1 py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center justify-center gap-1.5 text-sm font-medium disabled:opacity-50 transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Confirm cooldown</span>
                    </>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}

// Inline fallback for close circle
function XCircle({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  );
}
