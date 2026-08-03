import React from 'react';
import { AdminQueuesClient } from '@/components/AdminQueuesClient';

export const metadata = {
  title: 'Queues | PingFlow Admin',
  description: 'Monitor queue health, worker status, and manage global queue operations.',
};

export default function Page() {
  return <AdminQueuesClient />;
}
