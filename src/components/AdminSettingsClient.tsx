'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Megaphone,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
  Radio,
  Clock,
  Shield,
  Activity,
  XCircle
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';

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

export function AdminSettingsClient() {
  const { getToken, isLoaded, userId } = useAuth();

  // Banner state
  const [bannerSeverity, setBannerSeverity] = useState<'INFO' | 'WARNING' | 'CRITICAL'>('WARNING');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerMessage, setBannerMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // Audit state
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [actionFilter, setActionFilter] = useState('ALL');

  const fetchAuditLog = useCallback(async () => {
    if (!userId) return;
    setIsLoadingAudit(true);
    try {
      const token = await getToken();
      if (!token) return;

      const res = await fetch(`/api-backend/admin/audit-log?limit=15&page=${currentPage}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data.success) {
          setAuditLog(data.log || []);
          if (data.total) {
            setTotalPages(Math.ceil(data.total / 15) || 1);
          }
        }
      } else {
        const text = await res.text();
        console.error('Expected JSON from /admin/audit-log, got:', text.substring(0, 100));
      }
    } catch (err) {
      console.error('Failed to retrieve operational audit log:', err);
    } finally {
      setIsLoadingAudit(false);
    }
  }, [getToken, currentPage, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchAuditLog();
    } else if (isLoaded && !userId) {
      setIsLoadingAudit(false);
    }
  }, [isLoaded, userId, fetchAuditLog]);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTitle.trim() || !bannerMessage.trim()) return;

    setIsSubmitting(true);
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/admin/infra/banner', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          severity: bannerSeverity,
          title: bannerTitle,
          message: bannerMessage
        })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setBannerTitle('');
        setBannerMessage('');
        setSuccessMsg(`Notice sent: "${bannerTitle}" was delivered to all workspace connections.`);
        setTimeout(() => setSuccessMsg(''), 4500);
        // Refresh audit log to capture the broadcast action
        fetchAuditLog();
      } else {
        alert(`Failed to send notice: ${data.error || 'System error'}`);
      }
    } catch (err) {
      console.error('Notice broadcast failed:', err);
      alert('Network failure while sending the notice.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filter audit log locally on client for smoother searching
  const filteredAudit = auditLog.filter(entry => {
    if (actionFilter === 'ALL') return true;
    return entry.action_type === actionFilter;
  });

  const getOutcomeColor = (outcome: string) => {
    switch (outcome) {
      case 'completed':
        return 'bg-success-50 text-success-700';
      case 'failed':
        return 'bg-danger-50 text-danger-700';
      default:
        return 'bg-primary-50 text-primary-700';
    }
  };

  return (
    <div className="p-8 lg:p-10 max-w-7xl mx-auto space-y-8 bg-gray-50 min-h-screen">

      {/* Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end pb-4 border-b border-gray-200 gap-4">
        <div>
          <span className="text-xs font-medium text-gray-500 mb-1.5 block">
            Platform configuration
          </span>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Platform settings</h1>
          <p className="text-sm text-gray-500 mt-1">
            Send notices to active clients, review the compliance log, and check server activity.
          </p>
        </div>
        <button
          onClick={() => { fetchAuditLog(); }}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm transition-all"
        >
          <RefreshCw className={`w-4 h-4 ${isLoadingAudit ? 'animate-spin' : ''}`} />
          <span>Refresh log</span>
        </button>
      </header>

      {/* Success Notification */}
      {successMsg && (
        <div className="p-4 rounded-xl bg-success-50 border border-success-100 text-success-700 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        {/* Banner Broadcast Card (Left/Smaller Column) */}
        <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden lg:col-span-1">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-warning-600" />
            <h3 className="text-sm font-semibold text-gray-900 tracking-tight">Send a notice</h3>
          </div>

          <form onSubmit={handleBroadcast} className="p-5 space-y-4 text-sm">
            {/* Severity level */}
            <div className="space-y-1.5">
              <label className="block font-medium text-gray-600 text-xs">Priority level</label>
              <div className="flex gap-2">
                {(['INFO', 'WARNING', 'CRITICAL'] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setBannerSeverity(s)}
                    className={`flex-1 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                      bannerSeverity === s
                        ? s === 'CRITICAL' ? 'border-danger-500 text-danger-700 bg-danger-50'
                          : s === 'WARNING' ? 'border-warning-500 text-warning-700 bg-warning-50'
                          : 'border-primary-500 text-primary-700 bg-primary-50'
                        : 'border-gray-300 text-gray-500 hover:bg-gray-50'
                    }`}
                  >
                    {s.charAt(0) + s.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>

            {/* Alert Title */}
            <div className="space-y-1.5">
              <label className="block font-medium text-gray-600 text-xs">Notice title</label>
              <input
                type="text"
                placeholder="e.g. Scheduled Redis Maintenance"
                value={bannerTitle}
                onChange={e => setBannerTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                required
              />
            </div>

            {/* Alert message body */}
            <div className="space-y-1.5">
              <label className="block font-medium text-gray-600 text-xs">Message</label>
              <textarea
                placeholder="Details of the operational incident, time frames, and potential service interruptions..."
                value={bannerMessage}
                onChange={e => setBannerMessage(e.target.value)}
                rows={4}
                className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors resize-none"
                required
              />
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isSubmitting || !bannerTitle.trim() || !bannerMessage.trim()}
              className="w-full py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg flex items-center justify-center gap-1.5 font-medium text-sm transition-colors disabled:opacity-40"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending notice...</span>
                </>
              ) : (
                <>
                  <Radio className="w-4 h-4" />
                  <span>Send notice</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* System Audit Register Card (Right/Larger Column) */}
        <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden lg:col-span-2">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary-600" />
              <h3 className="text-sm font-semibold text-gray-900 tracking-tight">Audit log</h3>
            </div>

            {/* Audit log filters */}
            <div className="flex items-center gap-2 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700">
              <SlidersHorizontal className="w-4 h-4 text-gray-400" />
              <select
                value={actionFilter}
                onChange={e => setActionFilter(e.target.value)}
                className="bg-transparent text-sm text-gray-700 border-none outline-none focus:ring-0 cursor-pointer"
              >
                <option value="ALL">All actions</option>
                <option value="QUEUE_DRAIN_ENABLE">Queue drain</option>
                <option value="CREDITS_ADJUST">Credit adjustment</option>
                <option value="INFRA_BANNER">Notice broadcast</option>
                <option value="SESSION_COOLDOWN">Session cooldown</option>
                <option value="ACCOUNT_SUSPEND">Tenant suspension</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            {isLoadingAudit ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
                <span className="text-sm text-gray-500 font-medium">Loading audit log...</span>
              </div>
            ) : filteredAudit.length === 0 ? (
              <div className="py-20 text-center text-sm text-gray-500">
                No recent administrative actions recorded.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase">Operator</th>
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase">Action</th>
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase">Target</th>
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase">Reason</th>
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase">Outcome</th>
                    <th className="px-5 py-3 text-xs font-medium text-gray-500 uppercase text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredAudit.map((entry) => (
                    <tr key={entry.id} className="hover:bg-gray-50 transition-colors group">

                      <td className="px-5 py-3 text-sm text-gray-600 font-mono max-w-[100px] truncate" title={entry.operator_id}>
                        {entry.operator_id.slice(0, 12)}...
                      </td>

                      <td className="px-5 py-3">
                        <span className="text-sm font-medium text-gray-900">{entry.action_type}</span>
                      </td>

                      <td className="px-5 py-3 text-sm text-gray-600">
                        <div>
                          <span className="font-medium text-gray-700">{entry.target_type}</span>
                          <span className="text-xs text-gray-400 block font-mono">{entry.target_id.slice(0, 12)}...</span>
                        </div>
                      </td>

                      <td className="px-5 py-3 text-sm text-gray-600 max-w-xs truncate" title={entry.reason}>
                        {entry.reason || 'No compliance notes recorded'}
                      </td>

                      <td className="px-5 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getOutcomeColor(entry.outcome)}`}>
                          {entry.outcome}
                        </span>
                      </td>

                      <td className="px-5 py-3 text-right text-sm text-gray-500">
                        {new Date(entry.created_at).toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false
                        })}
                      </td>

                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Audit pagination */}
          {totalPages > 1 && (
            <div className="p-4 border-t border-gray-100 flex items-center justify-between text-sm">
              <span className="text-gray-500">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={currentPage === 1 || isLoadingAudit}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>
                <button
                  disabled={currentPage === totalPages || isLoadingAudit}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>

      </div>

    </div>
  );
}
