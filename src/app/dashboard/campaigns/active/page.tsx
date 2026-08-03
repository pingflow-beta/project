'use client';

import React, { useState, useEffect } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import Link from 'next/link';
import {
  Box,
  Send,
  Clock,
  Plus,
  Loader2,
  Activity,
  RefreshCw,
  Play,
  FileUp
} from 'lucide-react';

export default function ActiveCampaignsPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [activeCampaigns, setActiveCampaigns] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchActiveCampaigns = async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/campaigns?profileId=${user?.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        // Filter campaigns to only show running or queued workloads
        const active = (data.campaigns || []).filter(
          (c: any) => c.status === 'running' || c.status === 'queued'
        );
        setActiveCampaigns(active);
      } else {
        console.error('Expected JSON but got HTML for Active Campaigns list.');
      }
    } catch (err) {
      console.error('Failed to fetch active campaigns:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (isLoaded && user) {
      fetchActiveCampaigns();

      // Auto-poll active workloads every 5 seconds to show live progress updates
      const pollInterval = setInterval(() => {
        fetchActiveCampaigns(true);
      }, 5000);

      return () => clearInterval(pollInterval);
    }
  }, [isLoaded, user]);

  if (!isLoaded || isLoading) {
    return (
      <div className="p-8 min-h-[60vh] flex flex-col items-center justify-center">
        <Loader2 className="w-6 h-6 text-primary-600 animate-spin mb-3" />
        <span className="text-sm text-gray-500">Loading active campaigns...</span>
      </div>
    );
  }

  return (
    <main className="p-8 max-w-6xl mx-auto">

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-2xl font-semibold text-gray-900 tracking-tight">Active campaigns</h2>
          <p className="text-gray-500 text-sm mt-1">Real-time status of your currently running campaigns.</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => fetchActiveCampaigns(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            href="/dashboard/campaigns/new"
            className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            New campaign
          </Link>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-8">
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-primary-50 rounded-lg flex items-center justify-center text-primary-600">
              <Activity className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-gray-500">Active campaigns</span>
          </div>
          <p className="text-2xl font-semibold text-gray-900">
            {activeCampaigns.length}
          </p>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-xs">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-success-50 rounded-lg flex items-center justify-center text-success-600">
              <Clock className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-gray-500">Messages remaining</span>
          </div>
          <p className="text-2xl font-semibold text-gray-900">
            {activeCampaigns.reduce((acc, curr) => acc + ((curr.total_contacts || 0) - (curr.sent_count || 0) - (curr.failed_count || 0)), 0).toLocaleString()}
          </p>
        </div>
      </div>

      {/* Active campaigns list */}
      {activeCampaigns.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center border border-dashed border-gray-300 rounded-xl bg-gray-50/50">
          <div className="w-12 h-12 rounded-xl bg-white border border-gray-200 flex items-center justify-center mb-4 text-gray-400">
            <Box className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-gray-900 mb-1">No active campaigns</h3>
          <p className="text-gray-500 text-sm max-w-sm text-center mb-6">All campaigns have finished processing. Start a new one when you're ready.</p>
          <Link
            href="/dashboard/campaigns/new"
            className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-xs transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            New campaign
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {activeCampaigns.map((camp) => {
            const processed = (camp.sent_count || 0) + (camp.failed_count || 0);
            const total = camp.total_contacts || 1;
            const progressPercent = Math.min(100, Math.round((processed / total) * 100));

            return (
              <div
                key={camp.id}
                className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs"
              >
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-5">
                  <div>
                    <h3 className="text-base font-medium text-gray-900 flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse" />
                      {camp.name}
                    </h3>
                    {camp.session_id && (
                      <p className="text-xs text-gray-400 mt-0.5">Session: {camp.session_id}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary-50 text-primary-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse" />
                      {camp.status}
                    </span>
                    <span className="text-sm text-gray-500">
                      {processed} / {total} processed
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden mb-5">
                  <div
                    className="bg-primary-500 h-full rounded-full transition-all duration-1000"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {camp.media_url && (
                  <div className="mb-5">
                    <a
                      href={camp.media_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3 py-1.5 bg-primary-50 border border-primary-100 hover:bg-primary-100 rounded-lg text-primary-700 text-xs font-medium transition-colors"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      View attachment
                    </a>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm border-t border-gray-100 pt-4">
                  <div>
                    <span className="text-gray-500">Sent</span>
                    <span className="text-success-600 font-medium ml-1.5">{camp.sent_count || 0}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Failed</span>
                    <span className="text-danger-600 font-medium ml-1.5">{camp.failed_count || 0}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Progress</span>
                    <span className="text-gray-900 font-medium ml-1.5">{progressPercent}%</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Status</span>
                    <span className="text-gray-900 font-medium ml-1.5 capitalize">{camp.status}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
