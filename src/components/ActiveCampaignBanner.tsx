'use client';

import React from 'react';
import { useActiveCampaign } from './ActiveCampaignProvider';
import { Loader2, Activity, XSquare, ArrowRight } from 'lucide-react';
import Link from 'next/link';

export function ActiveCampaignBanner() {
  const { activeCampaign, stopCampaign, isStopping } = useActiveCampaign();

  if (!activeCampaign) return null;

  const total = activeCampaign.total_contacts || 1;
  const processed = (activeCampaign.sent_count || 0) + (activeCampaign.failed_count || 0);
  const progressPercent = Math.min(100, Math.round((processed / total) * 100));

  return (
    <div className="bg-primary-600 border-b border-primary-700 text-white px-4 py-3 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        
        {/* Left side: Status and Progress */}
        <div className="flex items-center gap-4 flex-1 w-full">
          <div className="hidden sm:flex p-2 bg-white/20 rounded-lg">
            <Activity className="w-5 h-5 text-white animate-pulse" />
          </div>
          
          <div className="flex-1 w-full">
            <div className="flex justify-between items-end mb-1">
              <span className="text-sm font-semibold tracking-tight truncate mr-4">
                Active Campaign: {activeCampaign.name}
              </span>
              <span className="text-xs font-medium bg-white/20 px-2 py-0.5 rounded-full whitespace-nowrap">
                {processed} / {total}
              </span>
            </div>
            {/* Progress bar */}
            <div className="w-full bg-primary-800/50 rounded-full h-1.5 overflow-hidden">
              <div 
                className="bg-white h-1.5 rounded-full transition-all duration-500 ease-in-out"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Right side: Actions */}
        <div className="flex items-center gap-3 w-full sm:w-auto shrink-0">
          <Link
            href={`/dashboard/campaigns/${activeCampaign.id}`}
            className="flex-1 sm:flex-none inline-flex justify-center items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <span>Status</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          
          <button
            onClick={() => {
              if (confirm('Are you sure you want to stop this campaign? Any remaining messages will be cancelled.')) {
                stopCampaign(activeCampaign.id);
              }
            }}
            disabled={isStopping}
            className="flex-1 sm:flex-none inline-flex justify-center items-center gap-1.5 px-3 py-1.5 bg-danger-500 hover:bg-danger-600 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            {isStopping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <XSquare className="w-3.5 h-3.5" />
            )}
            <span>{isStopping ? 'Stopping...' : 'Stop'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
