'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  History,
  Search,
  DollarSign,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Loader2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  SlidersHorizontal,
  Copy,
  CheckCircle,
  Plus,
  Download,
  Trash2,
  Users,
  Percent
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';

interface Transaction {
  id: string;
  profile_id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string;
  campaign_id: string | null;
  reference_id: string | null;
  status: string;
  created_at: string;
}

interface PaymentTransaction {
  id: string;
  profile_id: string;
  type: string;
  amount_inr_paise: number;
  currency: string;
  status: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  created_at: string;
  profiles?: {
    first_name: string;
    last_name: string;
    email: string;
  };
}

interface FinancialSummary {
  totalReserved: number;
  totalRefunded: number;
  totalConsumed: number;
}

interface MetricRevenue {
  thisMonth: number;
  thisQuarter: number;
  thisYear: number;
  lifetime: number;
}

interface MetricUsers {
  registered: number;
  active: number;
  inactive: number;
}

interface MetricSpends {
  creditsConsumed: number;
  manualSpends: number;
  totalSpends: number;
}

interface MetricProfitability {
  netProfit: number;
}

interface SystemMetrics {
  revenue: MetricRevenue;
  users: MetricUsers;
  spends: MetricSpends;
  profitability: MetricProfitability;
}

interface ManualSpend {
  id: string;
  amount: number;
  category: string;
  description: string;
  date: string;
}

export function AdminLedgerClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [ledger, setLedger] = useState<Transaction[]>([]);
  const [payments, setPayments] = useState<PaymentTransaction[]>([]);
  const [activeTab, setActiveTab] = useState<'LEDGER' | 'PAYMENTS'>('LEDGER');
  const [summary, setSummary] = useState<FinancialSummary>({ totalReserved: 0, totalRefunded: 0, totalConsumed: 0 });
  const [metrics, setMetrics] = useState<SystemMetrics>({
    revenue: { thisMonth: 0, thisQuarter: 0, thisYear: 0, lifetime: 0 },
    users: { registered: 0, active: 0, inactive: 0 },
    spends: { creditsConsumed: 0, manualSpends: 0, totalSpends: 0 },
    profitability: { netProfit: 0 }
  });
  const [manualSpends, setManualSpends] = useState<ManualSpend[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Filtering & Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Spend Modal Form States
  const [isSpendModalOpen, setIsSpendModalOpen] = useState(false);
  const [spendAmount, setSpendAmount] = useState('');
  const [spendCategory, setSpendCategory] = useState('Infrastructure');
  const [spendDescription, setSpendDescription] = useState('');
  const [spendLoading, setSpendLoading] = useState(false);
  const [downloadingUsers, setDownloadingUsers] = useState(false);

  const fetchLedger = useCallback(async () => {
    if (!userId) return;
    setIsLoading(true);
    setIsError(false);
    try {
      const token = await getToken();
      if (!token) return;

      const [ledgerRes, paymentsRes] = await Promise.all([
        fetch(`/api-backend/admin/financials/ledger?page=${currentPage}&limit=20`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        fetch(`/api-backend/admin/financials/payments?page=${currentPage}&limit=50`, {
          headers: { Authorization: `Bearer ${token}` }
        })
      ]);

      if (!ledgerRes.ok) {
        if (ledgerRes.status === 403) {
          throw new Error('Access denied: you must be a super admin to view the financials page.');
        }
        throw new Error('Failed to load the financial ledger.');
      }

      const ledgerContentType = ledgerRes.headers.get("content-type");
      if (ledgerContentType && ledgerContentType.indexOf("application/json") !== -1) {
        const data = await ledgerRes.json();
        if (data.success) {
          setLedger(data.ledger || []);
          if (data.summary) {
            setSummary(data.summary);
          }
          if (data.pagination) {
            setTotalPages(data.pagination.pages || 1);
          }
          if (data.metrics) {
            setMetrics(data.metrics);
          }
          if (data.manualSpends) {
            setManualSpends(data.manualSpends);
          }
        }
      } else {
        const text = await ledgerRes.text();
        console.error('Expected JSON from ledger, got:', text.substring(0, 100));
        throw new Error('Server returned an unexpected response. Please try again.');
      }

      if (paymentsRes.ok) {
        const paymentsData = await paymentsRes.json();
        if (paymentsData.success) {
          setPayments(paymentsData.payments || []);
        }
      }
    } catch (err: any) {
      console.error('Failed to retrieve financial ledger:', err);
      setIsError(true);
      setErrorMsg(err.message || 'Error communicating with the financial database.');
    } finally {
      setIsLoading(false);
    }
  }, [getToken, currentPage, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchLedger();
    } else if (isLoaded && !userId) {
      setIsLoading(false);
    }
  }, [isLoaded, userId, fetchLedger]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleAddSpend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spendAmount || isNaN(Number(spendAmount))) return;
    setSpendLoading(true);
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/admin/financials/spends', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: parseFloat(spendAmount),
          category: spendCategory,
          description: spendDescription
        })
      });
      if (res.ok) {
        setSpendAmount('');
        setSpendDescription('');
        setSpendCategory('Infrastructure');
        setIsSpendModalOpen(false);
        fetchLedger(); // Refresh
      } else {
        alert('Failed to save manual spend.');
      }
    } catch (err) {
      console.error('Error adding spend:', err);
    } finally {
      setSpendLoading(false);
    }
  };

  const handleDeleteSpend = async (id: string) => {
    if (!confirm('Are you sure you want to delete this expense record?')) return;
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/admin/financials/spends/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchLedger();
      } else {
        alert('Failed to delete spend.');
      }
    } catch (err) {
      console.error('Error deleting spend:', err);
    }
  };

  const handleDownloadUsers = async () => {
    setDownloadingUsers(true);
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/admin/users', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to retrieve user directory.');
      const data = await res.json();
      if (data.success && data.users) {
        const headers = ['Clerk ID', 'Name', 'Email', 'Credits', 'Role', 'Created At'];
        const rows = data.users.map((u: any) => [
          u.clerk_id,
          u.full_name || '',
          u.email || '',
          u.credits || 0,
          u.role || 'user',
          new Date(u.created_at).toISOString()
        ]);

        const csvContent = [
          headers.join(','),
          ...rows.map((row: any) => row.map((val: any) => `"${String(val).replace(/"/g, '""')}"`).join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `pingflow_users_${Date.now()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to download user list.');
    } finally {
      setDownloadingUsers(false);
    }
  };

  const getTxTypeStyle = (type: string) => {
    switch (type) {
      case 'TOPUP':
      case 'ADMIN_ADJUSTMENT':
        return 'bg-success-50 text-success-700';
      case 'RESERVATION':
        return 'bg-warning-50 text-warning-700';
      case 'RELEASE':
      case 'REFUND':
        return 'bg-primary-50 text-primary-700';
      default:
        return 'bg-gray-100 text-gray-600';
    }
  };

  const filteredLedger = ledger.filter(tx => {
    const query = searchQuery.toLowerCase();
    const typeMatch = typeFilter === 'ALL' || tx.type === typeFilter;
    const searchMatch =
      (tx.description || '').toLowerCase().includes(query) ||
      (tx.profile_id || '').toLowerCase().includes(query) ||
      (tx.reference_id || '').toLowerCase().includes(query) ||
      (tx.type || '').toLowerCase().includes(query);
    return typeMatch && searchMatch;
  });

  return (
    <div className="p-8 lg:p-10 max-w-7xl mx-auto space-y-8 bg-gray-50 min-h-screen">

      {/* Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center pb-4 border-b border-gray-200 gap-4">
        <div>
          <span className="text-xs font-medium text-gray-500 mb-1.5 block">
            Financial overview
          </span>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Financial ledger &amp; billing</h1>
          <p className="text-sm text-gray-500 mt-1">
            Ledger audit, revenue analytics, cost centers, and manual expense records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleDownloadUsers}
            disabled={downloadingUsers}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm transition-all disabled:opacity-50"
          >
            {downloadingUsers ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>Export users (CSV)</span>
          </button>

          <button
            onClick={() => setIsSpendModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-sm transition-all font-medium"
          >
            <Plus className="w-4 h-4" />
            <span>Log manual expense</span>
          </button>

          <button
            onClick={() => { fetchLedger(); }}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {isError ? (
        <div className="p-6 rounded-xl bg-danger-50 border border-danger-100 text-danger-700 text-sm flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-danger-600 shrink-0" />
            <span className="font-semibold text-sm">Permission required</span>
          </div>
          <p>{errorMsg}</p>
          <p className="text-gray-500">
            Ensure your user profile is registered with role <strong>SUPER_ADMIN</strong>.
          </p>
        </div>
      ) : (
        <>
          {/* Business Intelligence Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">

            {/* Revenue Card */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">Revenue</span>
                  <DollarSign className="w-4 h-4 text-success-600" />
                </div>
                <div className="text-2xl font-semibold tracking-tight text-gray-900 mt-2">
                  ₹{metrics.revenue.lifetime.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
                <span className="text-xs text-gray-500">All-time collected platform revenue</span>
              </div>
              <div className="grid grid-cols-3 gap-1 pt-3 border-t border-gray-100 text-xs text-gray-600">
                <div>
                  <span className="text-gray-500 block">MTD</span>
                  <span>₹{metrics.revenue.thisMonth.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">QTD</span>
                  <span>₹{metrics.revenue.thisQuarter.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">YTD</span>
                  <span>₹{metrics.revenue.thisYear.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            {/* Users Card */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">Tenant directory</span>
                  <Users className="w-4 h-4 text-primary-600" />
                </div>
                <div className="text-2xl font-semibold tracking-tight text-gray-900 mt-2">
                  {metrics.users.registered} <span className="text-sm font-normal text-gray-500">tenants</span>
                </div>
                <span className="text-xs text-gray-500">Registered SaaS operators</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-gray-100 text-xs text-gray-600">
                <div className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-success-500"></div>
                  <span>{metrics.users.active} Active</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-gray-300"></div>
                  <span>{metrics.users.inactive} Inactive</span>
                </div>
              </div>
            </div>

            {/* Cost Centers Card */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">System spends</span>
                  <ArrowUpRight className="w-4 h-4 text-danger-600" />
                </div>
                <div className="text-2xl font-semibold tracking-tight text-gray-900 mt-2">
                  ₹{metrics.spends.totalSpends.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
                <span className="text-xs text-gray-500">Consolidated operating &amp; server spends</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-gray-100 text-xs text-gray-600">
                <div>
                  <span className="text-gray-500 block">Message costs</span>
                  <span>₹{metrics.spends.creditsConsumed.toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">Manual expenses</span>
                  <span>₹{metrics.spends.manualSpends.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            {/* Profitability Card */}
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">Net profitability</span>
                  {metrics.profitability.netProfit >= 0 ? (
                    <TrendingUp className="w-4 h-4 text-success-600" />
                  ) : (
                    <TrendingDown className="w-4 h-4 text-danger-600" />
                  )}
                </div>
                <div className={`text-2xl font-semibold tracking-tight mt-2 ${metrics.profitability.netProfit >= 0 ? 'text-success-600' : 'text-danger-600'}`}>
                  ₹{metrics.profitability.netProfit.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
                <span className="text-xs text-gray-500">Gross revenue minus all operating costs</span>
              </div>
              <div className="pt-3 border-t border-gray-100 text-xs">
                {metrics.profitability.netProfit >= 0 ? (
                  <span className="text-success-600 font-medium flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" /> System in net surplus
                  </span>
                ) : (
                  <span className="text-danger-600 font-medium flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" /> System operating in deficit
                  </span>
                )}
              </div>
            </div>

          </div>

          {/* Operational / Ledger Reserve Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
              <span className="text-xs font-medium text-gray-500 block mb-2">Escrow credit reserve</span>
              <span className="text-xl font-semibold tracking-tight text-warning-600 block">
                {summary.totalReserved.toLocaleString()} CR
              </span>
              <span className="text-xs text-gray-500 mt-1 block">Credits locked for queued/active campaigns</span>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
              <span className="text-xs font-medium text-gray-500 block mb-2">System consumed volume</span>
              <span className="text-xl font-semibold tracking-tight text-success-600 block">
                {summary.totalConsumed.toLocaleString()} CR
              </span>
              <span className="text-xs text-gray-500 mt-1 block">Credits consumed by successfully sent dispatches</span>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
              <span className="text-xs font-medium text-gray-500 block mb-2">Refunded failures</span>
              <span className="text-xl font-semibold tracking-tight text-primary-600 block">
                {summary.totalRefunded.toLocaleString()} CR
              </span>
              <span className="text-xs text-gray-500 mt-1 block">Credits returned to tenants for cancelled or failed sends</span>
            </div>
          </div>

          {/* Manual Spends / Cost Center Records */}
          {manualSpends.length > 0 && (
            <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
              <div className="p-5 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900 tracking-tight">Manual cost center entries</h3>
                <p className="text-xs text-gray-500 mt-0.5">Custom recorded financial investments, servers, and operations costs.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Logged date</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Category</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Description</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Expense value</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {manualSpends.map((spend) => (
                      <tr key={spend.id} className="hover:bg-gray-50 transition-colors group">
                        <td className="px-6 py-3 text-sm text-gray-600">
                          {new Date(spend.date).toLocaleDateString(undefined, {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric'
                          })}
                        </td>
                        <td className="px-6 py-3">
                          <span className="inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium bg-gray-100 text-gray-600">
                            {spend.category}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-sm text-gray-600 max-w-xs truncate" title={spend.description}>
                          {spend.description || 'No description recorded'}
                        </td>
                        <td className="px-6 py-3 text-sm font-semibold text-danger-600">
                          - ₹{spend.amount.toLocaleString()}
                        </td>
                        <td className="px-6 py-3 text-right">
                          <button
                            onClick={() => handleDeleteSpend(spend.id)}
                            className="p-1.5 text-gray-400 hover:text-danger-600 hover:bg-danger-50 rounded-lg transition-all"
                            title="Delete expense entry"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Tabs for Ledger vs Payments */}
          <div className="flex space-x-1 bg-gray-200/50 p-1 rounded-xl w-fit">
            <button
              onClick={() => setActiveTab('LEDGER')}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                activeTab === 'LEDGER'
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Credit Ledger
            </button>
            <button
              onClick={() => setActiveTab('PAYMENTS')}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                activeTab === 'PAYMENTS'
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Razorpay Payments
            </button>
          </div>

          {/* Ledger Table Section */}
          {activeTab === 'LEDGER' && (
            <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">

              {/* Action controls */}
              <div className="p-5 border-b border-gray-100 flex flex-col md:flex-row justify-between items-center gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 tracking-tight">Ledger transactions</h3>
                  <p className="text-xs text-gray-500 mt-0.5">Immutable record of every credit mutation, payment verification, and refund.</p>
                </div>

              <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
                {/* Type Filter */}
                <div className="flex items-center gap-2 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700">
                  <SlidersHorizontal className="w-4 h-4 text-gray-400" />
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="bg-transparent text-sm text-gray-700 border-none outline-none focus:ring-0 cursor-pointer"
                  >
                    <option value="ALL">All types</option>
                    <option value="TOPUP">Top-up</option>
                    <option value="RESERVATION">Reservation</option>
                    <option value="RELEASE">Release</option>
                    <option value="REFUND">Refund</option>
                    <option value="ADMIN_ADJUSTMENT">Admin adjustment</option>
                  </select>
                </div>

                {/* Search input */}
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search description, user, reference..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                  />
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3">
                  <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
                  <span className="text-sm text-gray-500 font-medium">Loading ledger transactions...</span>
                </div>
              ) : filteredLedger.length === 0 ? (
                <div className="py-20 text-center text-sm text-gray-500">
                  No transaction records found matching the active filter.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Timestamp</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Customer ID</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Type</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Amount</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Balance</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Description</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase text-right">Reference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredLedger.map((tx) => {
                      const isPositive = tx.amount >= 0;
                      return (
                        <tr key={tx.id} className="hover:bg-gray-50 transition-colors group">

                          <td className="px-6 py-3.5 text-sm text-gray-600">
                            {new Date(tx.created_at).toLocaleString('en-US', {
                              month: 'short',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                              hour12: false
                            })}
                          </td>

                          <td className="px-6 py-3.5 text-gray-500 select-all font-mono text-xs">
                            {tx.profile_id.slice(0, 15)}...
                          </td>

                          <td className="px-6 py-3.5">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getTxTypeStyle(tx.type)}`}>
                              {tx.type}
                            </span>
                          </td>

                          <td className="px-6 py-3.5 text-sm font-semibold">
                            <span className={isPositive ? 'text-success-600' : 'text-danger-600'}>
                              {isPositive ? '+' : ''}{tx.amount.toLocaleString()} CR
                            </span>
                          </td>

                          <td className="px-6 py-3.5 text-sm text-gray-600">
                            {tx.balance_after ? `${tx.balance_after.toLocaleString()} CR` : '—'}
                          </td>

                          <td className="px-6 py-3.5 text-sm text-gray-600 max-w-xs truncate" title={tx.description}>
                            {tx.description || 'No audit reason recorded'}
                          </td>

                          <td className="px-6 py-3.5 text-right">
                            {tx.reference_id ? (
                              <button
                                onClick={() => copyToClipboard(tx.reference_id!)}
                                className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-gray-200 hover:border-gray-300 text-gray-500 hover:text-gray-700 rounded-lg transition-colors group/btn font-mono text-xs"
                              >
                                <span>{tx.reference_id.slice(0, 10)}...</span>
                                {copiedId === tx.reference_id ? (
                                  <CheckCircle className="w-3 h-3 text-success-600" />
                                ) : (
                                  <Copy className="w-3 h-3 text-gray-400 group-hover/btn:text-gray-600 transition-colors" />
                                )}
                              </button>
                            ) : (
                              <span className="text-gray-400 italic text-xs">Internal</span>
                            )}
                          </td>

                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="p-4 border-t border-gray-100 flex items-center justify-between text-sm">
                <span className="text-gray-500">
                  Page {currentPage} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={currentPage === 1 || isLoading}
                    onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                    className="inline-flex items-center gap-1 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                  <button
                    disabled={currentPage === totalPages || isLoading}
                    onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                    className="inline-flex items-center gap-1 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

          </section>
          )}

          {/* Payments Table Section */}
          {activeTab === 'PAYMENTS' && (
            <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden mt-6">
              <div className="p-5 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900 tracking-tight">Razorpay Payments</h3>
                <p className="text-xs text-gray-500 mt-0.5">Record of top-ups and subscriptions with user contact details.</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/50">
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Date & Time</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">User details</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Order ID / Payment ID</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Type</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-sm text-gray-500 bg-gray-50/30">
                          No payments found.
                        </td>
                      </tr>
                    ) : (
                      payments.map((p) => (
                        <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-6 py-3.5 text-sm text-gray-600">
                            {new Date(p.created_at).toLocaleString()}
                          </td>
                          <td className="px-6 py-3.5">
                            <div className="flex flex-col">
                              <span className="text-sm font-medium text-gray-900">
                                {p.profiles?.first_name || ''} {p.profiles?.last_name || ''}
                              </span>
                              <span className="text-xs text-gray-500">{p.profiles?.email || p.profile_id}</span>
                            </div>
                          </td>
                          <td className="px-6 py-3.5">
                            <div className="flex flex-col gap-1">
                              {p.razorpay_order_id && (
                                <span className="text-xs text-gray-500 font-mono" title="Order ID">
                                  Ord: {p.razorpay_order_id}
                                </span>
                              )}
                              {p.razorpay_payment_id && (
                                <span className="text-xs text-gray-500 font-mono" title="Payment ID">
                                  Pay: {p.razorpay_payment_id}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2 py-0.5 rounded">
                              {p.type}
                            </span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              p.status === 'CAPTURED' ? 'bg-success-50 text-success-700' :
                              p.status === 'FAILED' ? 'bg-danger-50 text-danger-700' :
                              'bg-warning-50 text-warning-700'
                            }`}>
                              {p.status}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 text-sm font-semibold text-right text-gray-900">
                            ₹{(p.amount_inr_paise / 100).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
      )}

      {/* Manual Expense Modal */}
      {isSpendModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-semibold text-gray-900 tracking-tight">Log manual expense</h3>
            <p className="text-sm text-gray-500 leading-normal">
              Record operational spends such as server costs, mobile proxy costs, or marketing investments to track overall profitability.
            </p>

            <form onSubmit={handleAddSpend} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5">Amount (INR)</label>
                <input
                  type="number"
                  required
                  value={spendAmount}
                  onChange={(e) => setSpendAmount(e.target.value)}
                  placeholder="e.g. 1500"
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5">Category</label>
                <select
                  value={spendCategory}
                  onChange={(e) => setSpendCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                >
                  <option value="Infrastructure">Infrastructure (Hosting, Cloud DB)</option>
                  <option value="WhatsApp API">WhatsApp API / Cloud API</option>
                  <option value="Proxies / VPN">Proxies / Mobile VPN</option>
                  <option value="Marketing">Marketing / Acquisition</option>
                  <option value="Other">Other operational spends</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5">Description</label>
                <textarea
                  value={spendDescription}
                  onChange={(e) => setSpendDescription(e.target.value)}
                  placeholder="e.g. AWS monthly EC2 / RDS invoice payment"
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 leading-normal"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSpendModalOpen(false)}
                  className="px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={spendLoading}
                  className="px-3.5 py-2 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-lg text-sm transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {spendLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Log expense</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
