import React from 'react';
import { AdminLedgerClient } from '@/components/AdminLedgerClient';

export const metadata = {
  title: 'Financial Ledger | PingFlow Admin',
  description: 'View transaction history, revenue analytics, expenses, and profitability.',
};

export default function Page() {
  return <AdminLedgerClient />;
}
