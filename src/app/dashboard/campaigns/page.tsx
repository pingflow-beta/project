'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import Link from 'next/link';
import { io, Socket } from 'socket.io-client';
import {
  Send,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Calendar,
  FileUp,
  Loader2,
  AlertTriangle
} from 'lucide-react';

export default function CampaignsPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCampaign, setSelectedCampaign] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  const viewDetails = async (id: string) => {
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/campaigns/details/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      setSelectedCampaign(data);
      setIsModalOpen(true);
    } catch (err) {
      console.error('Failed to fetch details:', err);
    }
  };

  useEffect(() => {
    if (isLoaded && user) {
      getToken().then(token => {
        fetch('/api-backend/campaigns', {
          headers: { Authorization: `Bearer ${token}` }
        })
          .then(async res => {
            const contentType = res.headers.get("content-type");
            if (contentType && contentType.indexOf("application/json") !== -1) {
              const data = await res.json();
              setCampaigns(data.campaigns || []);
            } else {
              console.error("Non-JSON response from /api-backend/campaigns");
            }
            setIsLoading(false);
          })
          .catch(() => setIsLoading(false));
      });
    }
  }, [isLoaded, user, getToken]);

  // Realtime campaign status updates
  useEffect(() => {
    if (!user) return;
    let socket: Socket;
    const init = async () => {
      const token = await getToken();
      if (!token) return;
      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', { auth: { token } });
      socketRef.current = socket;
      socket.on('campaign_progress', (payload: { campaignId: string; sentCount: number; failedCount: number; status: string }) => {
        setCampaigns(prev => prev.map(c =>
          c.id === payload.campaignId
            ? { ...c, sent_count: payload.sentCount, failed_count: payload.failedCount, status: payload.status }
            : c
        ));
      });
      socket.on('campaign_completed', (payload: any) => {
        setCampaigns(prev => prev.map(c =>
          c.id === payload.campaignId ? { ...c, status: 'completed' } : c
        ));
      });
    };
    init();
    return () => { socket?.disconnect(); };
  }, [user, getToken]);

  const totalSent = campaigns.reduce((acc, curr) => acc + (curr.sent_count || 0), 0);
  const totalContacts = campaigns.reduce((acc, curr) => acc + (curr.total_contacts || 0), 0);
  const successRate = totalContacts > 0 ? Math.round((totalSent / totalContacts) * 100) : 0;

  if (!isLoaded || isLoading) {
    return (
      <div className="p-8 min-h-[60vh] flex flex-col items-center justify-center">
        <Loader2 className="w-6 h-6 text-primary-600 animate-spin mb-3" />
        <span className="text-sm text-gray-500">Loading campaigns...</span>
      </div>
    );
  }

  return (
    <main className="p-8 max-w-6xl mx-auto">

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-2xl font-semibold text-gray-900 tracking-tight">Campaigns</h2>
          <p className="text-gray-500 text-sm mt-1">Review and manage your messaging campaigns.</p>
        </div>
        <Link
          href="/dashboard/campaigns/new"
          className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          New campaign
        </Link>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-primary-50 rounded-lg flex items-center justify-center text-primary-600">
              <Send className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-gray-500">Total sent</span>
          </div>
          <p className="text-2xl font-semibold text-gray-900">{totalSent.toLocaleString()}</p>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-success-50 rounded-lg flex items-center justify-center text-success-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-gray-500">Success rate</span>
          </div>
          <p className="text-2xl font-semibold text-success-600">{successRate}%</p>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600">
              <Clock className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-gray-500">Active campaigns</span>
          </div>
          <p className="text-2xl font-semibold text-gray-900">
            {campaigns.filter(c => c.status === 'running').length}
          </p>
        </div>
      </div>

      {/* Campaign table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
        {campaigns.length === 0 ? (
          <div className="p-16 text-center flex flex-col items-center justify-center">
            <div className="w-12 h-12 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-center mb-4 text-gray-400">
              <Send className="w-5 h-5" />
            </div>
            <h3 className="text-base font-medium text-gray-900 mb-1">No campaigns yet</h3>
            <p className="text-gray-500 text-sm mb-6 max-w-sm">Get started by creating your first messaging campaign.</p>
            <Link
              href="/dashboard/campaigns/new"
              className="text-primary-600 hover:text-primary-700 text-sm font-medium"
            >
              Create a campaign &rarr;
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Name</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Sent</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Total</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Created</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {campaigns.map((camp) => (
                  <tr key={camp.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-900">{camp.name}</td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        camp.status === 'completed' ? 'bg-success-50 text-success-700' :
                        camp.status === 'running' ? 'bg-primary-50 text-primary-700' :
                        'bg-gray-100 text-gray-600'
                      }`}>
                        {camp.status === 'running' && <span className="w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse" />}
                        {camp.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-600">{camp.sent_count || 0}</td>
                    <td className="px-6 py-4 text-gray-600">{camp.total_contacts || 0}</td>
                    <td className="px-6 py-4 text-gray-500">
                      {new Date(camp.created_at).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' })}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/dashboard/campaigns/${camp.id}`}
                        className="text-primary-600 hover:text-primary-700 text-sm font-medium"
                      >
                        View details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Details modal */}
      {isModalOpen && selectedCampaign && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col shadow-xl animate-in fade-in zoom-in-95 duration-200">

            {/* Modal header */}
            <div className="px-6 py-5 border-b border-gray-200 flex justify-between items-center">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">{selectedCampaign.name}</h3>
                <p className="text-xs text-gray-500 mt-0.5">Created {new Date(selectedCampaign.created_at).toLocaleString()}</p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 transition-colors text-sm font-medium"
              >
                Close
              </button>
            </div>

            {/* Modal content */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                {/* Message details */}
                <div className="space-y-5">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Message body</label>
                    <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
                      {selectedCampaign.message_body}
                    </div>
                  </div>
                  {selectedCampaign.media_url && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">Attachment</label>
                      <a
                        href={selectedCampaign.media_url}
                        target="_blank"
                        className="flex items-center gap-2 p-3 bg-primary-50 text-primary-700 rounded-lg border border-primary-100 text-sm font-medium hover:bg-primary-100 transition-colors"
                      >
                        <FileUp className="w-4 h-4" />
                        Download attachment
                      </a>
                    </div>
                  )}
                </div>

                {/* Status summary */}
                <div className="bg-gray-50 rounded-xl p-5 border border-gray-200 flex flex-col justify-between">
                  <div>
                    <h4 className="text-sm font-medium text-gray-900 mb-5">Delivery summary</h4>
                    <div className="space-y-3.5 text-sm">
                      <div className="flex justify-between items-center text-gray-600">
                        <span>Total contacts</span>
                        <span className="font-semibold text-gray-900">{selectedCampaign.total_contacts}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-600">Sent</span>
                        <span className="font-semibold text-success-600">{selectedCampaign.sent_count}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-600">Failed</span>
                        <span className="font-semibold text-danger-600">{selectedCampaign.failed_count}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-5 mt-5 border-t border-gray-200">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-gray-600">Success rate</span>
                      <span className="text-2xl font-semibold text-primary-600">
                        {selectedCampaign.total_contacts > 0 ? Math.round((selectedCampaign.sent_count / selectedCampaign.total_contacts) * 100) : 0}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Contacts table */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-3">Recipients</label>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-gray-50 border-b border-gray-200 text-xs">
                      <tr>
                        <th className="px-6 py-3 font-medium text-gray-500 uppercase tracking-wider">Phone number</th>
                        <th className="px-6 py-3 font-medium text-gray-500 uppercase tracking-wider">Status</th>
                        <th className="px-6 py-3 font-medium text-gray-500 uppercase tracking-wider">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm">
                      {selectedCampaign.contacts?.map((contact: any) => (
                        <tr key={contact.id}>
                          <td className="px-6 py-3 text-gray-900">+{contact.phone_number}</td>
                          <td className="px-6 py-3">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                              contact.status === 'sent' ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'
                            }`}>
                              {contact.status}
                            </span>
                          </td>
                          <td className="px-6 py-3 text-gray-500">
                            {contact.sent_at ? new Date(contact.sent_at).toLocaleTimeString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
