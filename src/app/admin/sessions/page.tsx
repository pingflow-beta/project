import React from 'react';
import { AdminSessionsClient } from '@/components/AdminSessionsClient';

export const metadata = {
  title: 'Sessions | PingFlow Admin',
  description: 'Monitor WhatsApp session health, reputation scores, and enforce cooldowns.',
};

export default function Page() {
  return <AdminSessionsClient />;
}
