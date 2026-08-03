'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Send,
  Search,
  Pause,
  Play,
  XCircle,
  Loader2,
  CheckCircle,
  AlertTriangle,
  ArrowUpRight,
  RefreshCw,
  SlidersHorizontal,
  Layers,
  Activity,
  History
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';
import { LegalConsentModal } from './LegalConsentModal';

interface Profile {
  full_name: string;
  email: string;
}

interface Campaign {
  id: string;
  profile_id: string;
  name: string;
  message_body: string;
  total_contacts: number;
  sent_count: number;
  failed_count: number;
  credits_reserved: number;
  credits_refunded: number;
  status: 'draft' | 'queued' | 'running' | 'paused' | 'completed' | 'partially_completed' | 'failed' | 'cancelled';
  session_name: string;
  created_at: string;
  completed_at: string;
  last_heartbeat_at: string;
  profiles?: Profile;
}

export function AdminCampaignsClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modal State
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [actionType, setActionType] = useState<'pause' | 'resume' | 'cancel' | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const fetchCampaigns = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;

      const res = await fetch('/api-backend/admin/campaigns', {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data.success && data.campaigns) {
          setCampaigns(data.campaigns);
        }
      } else {
        const text = await res.text();
        console.error('Expected JSON from /admin/campaigns, got:', text.substring(0, 100));
      }
    } catch (err) {
      console.error('🛑 Failed to fetch campaigns:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getToken, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchCampaigns();
    } else if (isLoaded && !userId) {
      setIsLoading(false);
    }
  }, [isLoaded, userId, fetchCampaigns]);

  // Realtime Socket listener for campaign status updates
  useEffect(() => {
    let socket: Socket;
    const initSocket = async () => {
      const token = await getToken();
      if (!token) return;
      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', { auth: { token } });
      socket.emit('subscribe_admin_telemetry');
      socket.on('admin_action_feedback', () => {
        // Refresh campaign state on administrative actions
        fetchCampaigns();
      });
    };
    initSocket();
    return () => { socket?.disconnect(); };
  }, [getToken, fetchCampaigns]);

  const handleAction = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedCampaign || !actionType) return;

    if (actionType === 'resume' && !isLegalModalOpen) {
      setIsLegalModalOpen(true);
      return;
    }

    setIsLegalModalOpen(false);
    setIsSubmitting(true);
    const endpoint = `/api-backend/admin/campaigns/${selectedCampaign.id}/${actionType}`;
    const body = { reason: actionReason || `Admin force ${actionType}` };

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
        await fetchCampaigns();
        setActionType(null);
        setSelectedCampaign(null);
        setActionReason('');
        setSuccessMessage(
          actionType === 'pause' ? 'Campaign paused at next message boundary.' :
          actionType === 'resume' ? 'Campaign dispatched back to active queues.' :
          'Campaign execution terminated. Unsent credits returned to tenant ledger.'
        );
        setTimeout(() => setSuccessMessage(''), 4000);
      } else {
        alert(`Failed to execute campaign command: ${data.error || 'System error'}`);
      }
    } catch (err) {
      console.error('🛑 Administrative action failed:', err);
      alert('Network failure executing operation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredCampaigns = campaigns.filter((c) => {
    const nameMatch = c.name.toLowerCase().includes(searchQuery.toLowerCase());
    const emailMatch = c.profiles?.email.toLowerCase().includes(searchQuery.toLowerCase()) || false;
    const ownerMatch = c.profiles?.full_name.toLowerCase().includes(searchQuery.toLowerCase()) || false;
    const statusMatch = statusFilter === 'ALL' || c.status === statusFilter.toLowerCase();
    return (nameMatch || emailMatch || ownerMatch) && statusMatch;
  });

  // Business calculations
  const totalCampaigns = campaigns.length;
  const runningCampaigns = campaigns.filter(c => c.status === 'running').length;
  const queuedCampaigns = campaigns.filter(c => c.status === 'queued').length;
  const pausedCampaigns = campaigns.filter(c => c.status === 'paused').length;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'running':
        return 'bg-success-50 text-success-700';
      case 'queued':
        return 'bg-primary-50 text-primary-700';
      case 'paused':
        return 'bg-warning-50 text-warning-700';
      case 'completed':
        return 'bg-gray-100 text-gray-600';
      case 'cancelled':
        return 'bg-danger-50 text-danger-700';
      case 'failed':
        return 'bg-danger-50 text-danger-700';
      default:
        return 'bg-gray-100 text-gray-500';
    }
  };

  return (
    <div className="p-8 lg:p-10 max-w-7xl mx-auto space-y-8">

      {/* Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end pb-4 border-b border-gray-200 gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-xs tracking-wide text-gray-500">
              Operational fleet control
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Campaign operations</h1>
          <p className="text-sm text-gray-500 mt-1">
            Monitor active dispatch queues, checkpoint campaign progression, and handle emergency cancellations.
          </p>
        </div>
        <button
          onClick={() => { setIsLoading(true); fetchCampaigns(); }}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 hover:text-gray-900 rounded-lg text-sm transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Success Notification */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-success-50 border border-success-100 text-success-700 text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-3 duration-250">
          <CheckCircle className="w-4 h-4 text-success-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Campaign KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs">
          <span className="text-xs font-medium text-gray-500 block mb-2">Total campaigns</span>
          <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{totalCampaigns}</span>
          <span className="text-xs text-gray-500 mt-1 block">Platform-wide lifetime campaigns</span>
        </div>
        <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs">
          <span className="text-xs font-medium text-gray-500 block mb-2">Active processing</span>
          <span className="text-2xl font-semibold tracking-tight text-success-600 block">{runningCampaigns}</span>
          <span className="text-xs text-gray-500 mt-1 block">Campaigns currently routing through workers</span>
        </div>
        <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs">
          <span className="text-xs font-medium text-gray-500 block mb-2">Queued waiting</span>
          <span className="text-2xl font-semibold tracking-tight text-primary-600 block">{queuedCampaigns}</span>
          <span className="text-xs text-gray-500 mt-1 block">Scheduled campaigns awaiting warm nodes</span>
        </div>
        <div className="bg-white border border-gray-200 p-5 rounded-xl shadow-xs">
          <span className="text-xs font-medium text-gray-500 block mb-2">Halted &amp; paused</span>
          <span className="text-2xl font-semibold tracking-tight text-warning-600 block">{pausedCampaigns}</span>
          <span className="text-xs text-gray-500 mt-1 block">Administratively or safety-throttled dispatches</span>
        </div>
      </div>

      {/* Campaigns Directory Section */}
      <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">

        {/* Actions bar */}
        <div className="p-5 border-b border-gray-200 flex flex-col md:flex-row justify-between items-center gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900 tracking-tight">System campaign index</h3>
            <p className="text-xs text-gray-500 mt-0.5">Control live dispatches, track progress, and inspect owner accounts.</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            {/* Status Filter */}
            <div className="flex items-center gap-2 bg-white border border-gray-300 px-3 py-2 rounded-lg text-sm text-gray-700">
              <SlidersHorizontal className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white text-sm text-gray-700 border-none outline-none focus:ring-0 cursor-pointer"
              >
                <option value="ALL">All statuses</option>
                <option value="RUNNING">Active processing</option>
                <option value="QUEUED">Queued waiting</option>
                <option value="PAUSED">Halted / paused</option>
                <option value="COMPLETED">Finished</option>
                <option value="FAILED">Errored</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search campaign, user, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Campaign Data Table */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
              <span className="text-sm text-gray-500 font-medium">Loading campaign records...</span>
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="py-20 text-center text-sm text-gray-500">
              No matching campaign dispatches found.
            </div>
          ) : (
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-gray-50 text-gray-500 border-b border-gray-200 text-xs uppercase font-medium tracking-wider">
                  <th className="px-6 py-3 font-medium">Campaign / dispatch context</th>
                  <th className="px-6 py-3 font-medium">Account owner</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium">Dispatch progress</th>
                  <th className="px-6 py-3 font-medium text-right">Queue actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {filteredCampaigns.map((camp) => {
                  const sent = camp.sent_count || 0;
                  const total = camp.total_contacts || 1;
                  const progressPct = Math.min(100, Math.round((sent / total) * 100));

                  return (
                    <tr key={camp.id} className="hover:bg-gray-50 transition-colors group">

                      <td className="px-6 py-3.5">
                        <div>
                          <div className="font-medium text-gray-900">{camp.name || 'Untitled dispatch campaign'}</div>
                          <div className="flex items-center gap-1.5 mt-1 font-mono text-xs text-gray-500">
                            <span>Node: {camp.session_name || 'Global Shared'}</span>
                            <span>•</span>
                            <span>ID: {camp.id.slice(0, 8)}...</span>
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-3.5">
                        {camp.profiles ? (
                          <div>
                            <div className="font-medium text-gray-700">{camp.profiles.full_name || 'Anonymous Tenant'}</div>
                            <div className="text-xs text-gray-500 mt-0.5">{camp.profiles.email}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400 italic text-sm">System process</span>
                        )}
                      </td>

                      <td className="px-6 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusColor(camp.status)}`}>
                          {camp.status}
                        </span>
                      </td>

                      <td className="px-6 py-3.5">
                        <div className="w-36">
                          <div className="flex justify-between items-center text-xs text-gray-500 mb-1">
                            <span>{sent}/{total} sent</span>
                            <span>{progressPct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                camp.status === 'running' ? 'bg-primary-500 animate-pulse' :
                                camp.status === 'paused' ? 'bg-warning-500' :
                                camp.status === 'cancelled' ? 'bg-danger-500' : 'bg-primary-500'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-3.5 text-right space-x-2">
                        {camp.status === 'running' && (
                          <button
                            onClick={() => {
                              setSelectedCampaign(camp);
                              setActionType('pause');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 hover:text-gray-900 rounded-lg transition-colors"
                          >
                            <Pause className="w-3 h-3 text-warning-600" />
                            <span>Pause</span>
                          </button>
                        )}

                        {camp.status === 'paused' && (
                          <button
                            onClick={() => {
                              setSelectedCampaign(camp);
                              setActionType('resume');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 hover:text-gray-900 rounded-lg transition-colors"
                          >
                            <Play className="w-3 h-3 text-success-600" />
                            <span>Resume</span>
                          </button>
                        )}

                        {!['completed', 'failed', 'cancelled', 'partially_completed'].includes(camp.status) && (
                          <button
                            onClick={() => {
                              setSelectedCampaign(camp);
                              setActionType('cancel');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-danger-50 border border-danger-100 hover:bg-danger-100 text-danger-700 rounded-lg transition-colors"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Cancel</span>
                          </button>
                        )}

                        {['completed', 'failed', 'cancelled'].includes(camp.status) && (
                          <span className="text-xs text-gray-400 italic pr-2">Terminal state</span>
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

      {/* Operative Action Modal */}
      {actionType && selectedCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">

            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-200 flex justify-between items-center">
              <div>
                <span className="text-xs tracking-wide text-gray-500">Confirm action</span>
                <h2 className="text-sm font-semibold text-gray-900 mt-0.5">
                  {actionType === 'pause' && 'Pause active campaign'}
                  {actionType === 'resume' && 'Resume campaign dispatch'}
                  {actionType === 'cancel' && 'Terminate campaign execution'}
                </h2>
              </div>
              <button
                onClick={() => { setActionType(null); setSelectedCampaign(null); }}
                className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-700 transition-colors"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>

            {/* Warning Message for Cancel */}
            {actionType === 'cancel' && (
              <div className="m-6 p-3 bg-danger-50 border border-danger-100 rounded-lg text-sm text-danger-700 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-danger-600 mt-0.5" />
                <span>
                  <strong>Irreversible operation:</strong> This action halts campaign <strong>{selectedCampaign.name}</strong> immediately. All unsent contacts are skipped, and credits are calculated and refunded to customer ledger.
                </span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleAction} className="p-6 space-y-4 text-sm">

              {/* Context Details */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-600 space-y-1">
                <div>Campaign name: <strong className="text-gray-900">{selectedCampaign.name}</strong></div>
                <div>Account owner: <strong className="text-gray-900">{selectedCampaign.profiles?.full_name || 'System'}</strong></div>
                <div>Contacts pending: <strong className="text-gray-900">{selectedCampaign.total_contacts - selectedCampaign.sent_count} contacts</strong></div>
              </div>

              {/* Audit Reason */}
              <div>
                <label className="block font-medium text-gray-700 mb-1.5">Administrative reason (audit log record)</label>
                <textarea
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Explain why this action is being taken on behalf of the customer..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors resize-none"
                  required
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => { setActionType(null); setSelectedCampaign(null); }}
                  className="flex-1 py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 hover:text-gray-900 rounded-lg transition-colors font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex-1 py-2.5 text-white rounded-lg flex items-center justify-center gap-1.5 font-medium disabled:opacity-50 transition-colors ${
                    actionType === 'cancel'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-primary-600 hover:bg-primary-700'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>
                        {actionType === 'pause' && 'Confirm pause'}
                        {actionType === 'resume' && 'Confirm resume'}
                        {actionType === 'cancel' && 'Force terminate'}
                      </span>
                    </>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}
      
      <LegalConsentModal 
        isOpen={isLegalModalOpen} 
        onAccept={() => handleAction()} 
        onCancel={() => setIsLegalModalOpen(false)} 
      />
    </div>
  );
}
