import React from 'react';
import { AdminUsersClient } from '@/components/AdminUsersClient';

export const metadata = {
  title: 'Users | PingFlow Admin',
  description: 'Manage user accounts, adjust credits, set rate limits, and suspend accounts.',
};

export default function Page() {
  return <AdminUsersClient />;
}
