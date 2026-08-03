import React from 'react';
import { AdminCampaignsClient } from '@/components/AdminCampaignsClient';

export const metadata = {
  title: 'Campaigns | PingFlow Admin',
  description: 'Monitor active campaigns, pause delivery, and manage campaign operations.',
};

export default function Page() {
  return <AdminCampaignsClient />;
}
