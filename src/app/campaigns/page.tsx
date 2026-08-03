'use client';

import React from 'react';
import { BulkSender } from '@/components/BulkSender';
import { Search } from 'lucide-react';
import { useUser } from '@clerk/nextjs';

export default function CampaignsPage() {
  const { user, isLoaded } = useUser();

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-gray-400 text-sm">
          <div className="w-4 h-4 border-2 border-gray-300 border-t-primary-600 rounded-full animate-spin" />
          Loading...
        </div>
      </div>
    );
  }

  const profileId = user?.id || 'default_tenant';

  return (
    <main className="min-h-screen bg-gray-50 p-8 text-gray-900 font-sans">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-gray-900">Campaign Manager</h2>
          <p className="text-gray-500 text-sm mt-1">Create and manage your outbound campaigns.</p>
        </div>

        <div className="flex items-center gap-4 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search campaigns..."
              className="input pl-10"
            />
          </div>
        </div>
      </header>

      <div className="flex justify-center">
        <BulkSender profileId={profileId} />
      </div>
    </main>
  );
}
