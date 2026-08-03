import React from 'react';
import { Sidebar } from '@/components/Sidebar';
import { getCurrentUserInfo } from '@/lib/auth';

import { ActiveCampaignProvider } from '@/components/ActiveCampaignProvider';
import { ActiveCampaignBanner } from '@/components/ActiveCampaignBanner';
import { GlobalTermsGuard } from '@/components/GlobalTermsGuard';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const userInfo = await getCurrentUserInfo();
  const role = userInfo?.role || 'user';

  return (
    <ActiveCampaignProvider>
      <div className="flex min-h-screen bg-gray-50 flex-col">
        <GlobalTermsGuard>
          <ActiveCampaignBanner />
          <div className="flex flex-1 relative">
            <Sidebar role={role} />
            <div className="flex-1 lg:ml-[240px]">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-[72px] lg:pt-8 pb-8">
                {children}
              </div>
            </div>
          </div>
        </GlobalTermsGuard>
      </div>
    </ActiveCampaignProvider>
  );
}
