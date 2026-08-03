import React from 'react';
import { AdminSettingsClient } from '@/components/AdminSettingsClient';

export const metadata = {
  title: 'Settings | PingFlow Admin',
  description: 'Broadcast system notices, review audit logs, and manage platform configuration.',
};

export default function Page() {
  return <AdminSettingsClient />;
}
