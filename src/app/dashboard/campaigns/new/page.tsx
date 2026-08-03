import React from 'react';
import { BulkSender } from '@/components/BulkSender';
import { getCurrentUserInfo } from '@/lib/auth';
import { redirect } from 'next/navigation';

export default async function NewCampaignPage() {
  const userInfo = await getCurrentUserInfo();
  
  if (!userInfo) {
    redirect('/sign-in');
  }

  return (
    <main className="p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <p className="text-sm text-gray-500 mb-1">Campaigns → New</p>
        <h2 className="text-2xl font-semibold text-gray-900 tracking-tight">Create new campaign</h2>
        <p className="text-gray-500 text-sm mt-1">Upload contacts, write your message, and launch bulk sending.</p>
      </div>

      <BulkSender profileId={userInfo.clerkId} />
    </main>
  );
}
