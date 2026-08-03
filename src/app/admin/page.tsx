import React from 'react';
import { AdminOverviewClient } from '@/components/AdminOverviewClient';

export const metadata = {
  title: 'Executive Overview | PingFlow Admin',
  description: 'Global business and platform operations control center.',
};

export default function Page() {
  return (
    <div className="min-h-screen bg-gray-50">
      <AdminOverviewClient />
    </div>
  );
}
