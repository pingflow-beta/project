'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import {
  Wallet, Check, Zap, Cpu, Activity, Loader2, CheckCircle2,
  TrendingUp, ArrowUpRight, ArrowDownLeft, Lock, RefreshCw,
  AlertTriangle, CalendarDays, Shield, ChevronLeft, ChevronRight,
  Search, Download, Sparkles, Plus, Info
} from 'lucide-react';
import Script from 'next/script';
import { io } from 'socket.io-client';

const PLANS = [
  {
    name: 'STARTER',
    price: '₹0',
    priceSub: 'Free forever',
    credits: 50,
    bestFor: 'Perfect for testing and personal workflows',
    features: [
      '50 Monthly Messages',
      '1 Linked WhatsApp Session',
      '1 Active Campaign Limit',
      'Standard Queue Priority',
      'PingFlow Watermark Enforced',
      'Community Support Channel'
    ],
    cta: 'Current Plan',
    popular: false
  },
  {
    name: 'SCALE',
    price: '₹2,499',
    priceSub: 'billed monthly',
    credits: 10000,
    bestFor: 'For growing businesses scaling customer outreach',
    features: [
      '10,000 Monthly Messages',
      '3 Linked WhatsApp Sessions',
      '5 Concurrent Active Campaigns',
      'High Priority Queue (Fast)',
      'Remove PingFlow Watermarks',
      'Advanced Warmup Engine (Day 1-3)',
      'Priority Email & Chat Support'
    ],
    popular: true,
    cta: 'Upgrade to Scale'
  },
  {
    name: 'GROWTH',
    price: '₹7,999',
    priceSub: 'billed monthly',
    credits: 50000,
    bestFor: 'For high-volume marketing & enterprise teams',
    features: [
      '50,000 Monthly Messages',
      '10 Linked WhatsApp Sessions',
      'Unlimited Concurrent Campaigns',
      'Ultra Fast Queue (Dedicated worker pool)',
      'Remove PingFlow Watermarks',
      'Warmup Engine & Circuit Breaker',
      'Multi-Session Load Balancing',
      'Dedicated Account Slack Channel'
    ],
    popular: false,
    cta: 'Upgrade to Growth'
  },
];

type TxType = 'TOPUP' | 'RESERVATION' | 'RELEASE' | 'REFUND' | 'MONTHLY_RENEWAL' | 'ADMIN_ADJUSTMENT' | 'FAILED';
type TxStatus = 'VERIFIED' | 'PROCESSING' | 'RESERVED' | 'RELEASED' | 'REFUNDED' | 'FAILED' | 'PENDING_VERIFICATION';

interface Transaction {
  id: string;
  type: TxType;
  status: TxStatus;
  amount: number;
  balance_after: number;
  description: string;
  campaign_id: string | null;
  reference_id: string | null;
  created_at: string;
}

export default function UsageAndLogsPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();

  // Basic states
  const [wallet, setWallet] = useState({ monthly: 0, topup: 0 });
  const [currentTier, setCurrentTier] = useState('STARTER');
  const [hasPurchaseHistory, setHasPurchaseHistory] = useState(false);
  const [topupState, setTopupState] = useState<'IDLE' | 'GENERATING' | 'AWAITING' | 'VERIFYING' | 'CONFIRMED' | 'ERROR'>('IDLE');
  const [errorMessage, setErrorMessage] = useState('');

  // Real stats states from campaigns
  const [campaigns, setCampaigns] = useState<any[]>([]);

  // Real transactions states
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [txPage, setTxPage] = useState(1);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [txFilter, setTxFilter] = useState<string>('ALL');
  const [txSearch, setTxSearch] = useState<string>('');
  const [loadingTxs, setLoadingTxs] = useState(true);

  // Topup Experience states
  const [topupPreset, setTopupPreset] = useState<number | 'custom'>(999);
  const [customCredits, setCustomCredits] = useState<string>('1000');

  // Load all initial metrics
  const loadData = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) return;

      // 1. Wallet state
      const wRes = await fetch('/api-backend/billing/wallet', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const wData = await wRes.json();
      if (wData.wallet) setWallet(wData.wallet);

      // 2. Subscription state
      const sRes = await fetch('/api-backend/billing/subscription', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const sData = await sRes.json();
      if (sData.success) {
        if (sData.subscription) {
          setCurrentTier(sData.subscription.plan_tier || 'STARTER');
        } else {
          setCurrentTier('STARTER');
        }
        if (sData.hasPurchaseHistory) {
          setHasPurchaseHistory(true);
        }
      }

      // 3. Campaigns for stats
      const cRes = await fetch('/api-backend/campaigns', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const cData = await cRes.json();
      if (cData.campaigns) setCampaigns(cData.campaigns);

    } catch (err) {
      console.error('Error fetching billing data:', err);
    }
  }, [getToken]);

  // Fetch transactions with pagination & filter
  const fetchTxs = useCallback(async (page: number, type: string) => {
    try {
      setLoadingTxs(true);
      const token = await getToken();
      const res = await fetch(`/api-backend/billing/transactions?page=${page}&limit=10&type=${type}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setTransactions(data.transactions || []);
        setTxTotalPages(data.pagination?.pages || 1);
      }
    } catch (err) {
      console.error('Error fetching transactions:', err);
    } finally {
      setLoadingTxs(false);
    }
  }, [getToken]);

  // Reload statistics & transactions on startup and filter updates
  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user, loadData]);

  useEffect(() => {
    if (user) {
      fetchTxs(txPage, txFilter);
    }
  }, [user, fetchTxs, txPage, txFilter]);

  // Real-time updates via Socket connection
  useEffect(() => {
    if (!user) return;
    let socket: any = null;

    const initSocket = async () => {
      try {
        const token = await getToken();
        if (!token) return;

        socket = io('http://localhost:3001', { auth: { token } });

        socket.on('wallet_updated', (payload: any) => {
          if (payload.event === 'topup_processed' || payload.event === 'subscription_processed') {
            loadData();
            fetchTxs(txPage, txFilter);
            setTopupState('CONFIRMED');
            setTimeout(() => {
              setTopupState('IDLE');
            }, 3000);
          }
        });
      } catch (err) {
        console.error('Socket init failed:', err);
      }
    };

    initSocket();

    return () => {
      if (socket) socket.disconnect();
    };
  }, [user, getToken, loadData, fetchTxs, txPage, txFilter]);

  // Create Razorpay checkout for Topup
  const triggerTopupPayment = async (amountINR: number) => {
    if (topupState !== 'IDLE') return;
    setTopupState('GENERATING');
    setErrorMessage('');

    try {
      const token = await getToken();

      const res = await fetch('/api-backend/billing/razorpay/create-topup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ amountINR })
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create order');

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
        amount: data.order.amount,
        currency: data.order.currency,
        name: 'PingFlow Infrastructure',
        description: 'Ledger Topup Credits',
        order_id: data.order.orderId,
        handler: function (response: any) {
          setTopupState('VERIFYING');
        },
        prefill: {
          email: user?.primaryEmailAddress?.emailAddress,
        },
        theme: {
          color: '#2563EB' // Premium Indigo
        },
        modal: {
          ondismiss: function() {
             setTopupState('IDLE');
          }
        }
      };

      setTopupState('AWAITING');
      const rzp = new (window as any).Razorpay(options);
      rzp.on('payment.failed', function (response: any) {
         console.error('Payment failed:', response.error);
         setTopupState('ERROR');
         setErrorMessage(response.error.description || 'Payment failed');
      });
      rzp.open();

    } catch (err: any) {
      console.error(err);
      setTopupState('ERROR');
      setErrorMessage(err.message);
    }
  };

  // Create Razorpay checkout for Subscription Plan Upgrade
  const handleUpgradePlan = async (tier: string) => {
    if (topupState !== 'IDLE') return;
    setTopupState('GENERATING');
    setErrorMessage('');

    try {
      const token = await getToken();

      const res = await fetch('/api-backend/billing/razorpay/create-subscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ tier })
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create subscription order');

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
        amount: data.order.amount,
        currency: data.order.currency,
        name: 'PingFlow Infrastructure',
        description: `Upgrade to ${tier} Plan`,
        order_id: data.order.orderId,
        handler: function (response: any) {
          setTopupState('VERIFYING');
        },
        prefill: {
          email: user?.primaryEmailAddress?.emailAddress,
        },
        theme: {
          color: '#2563EB'
        },
        modal: {
          ondismiss: function() {
             setTopupState('IDLE');
          }
        }
      };

      setTopupState('AWAITING');
      const rzp = new (window as any).Razorpay(options);
      rzp.on('payment.failed', function (response: any) {
         console.error('Payment failed:', response.error);
         setTopupState('ERROR');
         setErrorMessage(response.error.description || 'Payment failed');
      });
      rzp.open();

    } catch (err: any) {
      console.error(err);
      setTopupState('ERROR');
      setErrorMessage(err.message);
    }
  };

  // Calculate live statistics
  const totalCampaigns = campaigns.length;
  const messagesSentThisMonth = campaigns.reduce((acc, c) => acc + (c.sent_count || 0), 0);
  const messagesFailedThisMonth = campaigns.reduce((acc, c) => acc + (c.failed_count || 0), 0);
  const activeCampaignsCount = campaigns.filter(c => c.status === 'running').length;
  const totalMessagesProcessed = messagesSentThisMonth + messagesFailedThisMonth;
  const successRate = totalMessagesProcessed > 0
    ? Math.round((messagesSentThisMonth / totalMessagesProcessed) * 100)
    : 100;

  // Compute daily dispatches for SVG chart (Last 7 days)
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return d.toISOString().split('T')[0];
  }).reverse();

  const dailyDispatches = last7Days.map(date => {
    return campaigns
      .filter(c => c.created_at && c.created_at.startsWith(date))
      .reduce((sum, c) => sum + (c.sent_count || 0), 0);
  });

  const maxDailyDispatch = Math.max(...dailyDispatches, 100);

  // Calculate average daily usage
  const averageDailyUsage = Math.round(
    dailyDispatches.reduce((a, b) => a + b, 0) / 7
  );

  // Peak dispatch day calculation
  const peakIndex = dailyDispatches.indexOf(Math.max(...dailyDispatches));
  const peakDayName = new Date(last7Days[peakIndex]).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
  const peakDayCount = dailyDispatches[peakIndex];

  // Resolve plan totals
  const currentPlanObj = PLANS.find(p => p.name === currentTier) || PLANS[0];
  const allocatedCredits = currentPlanObj.credits;

  // Calculate progress details
  const monthlyPercent = Math.min(100, Math.max(0, (wallet.monthly / allocatedCredits) * 100));
  const totalAvailableCapacity = wallet.monthly + wallet.topup;

  // Filter transactions locally by search string
  const filteredTxs = transactions.filter(tx => {
    if (!txSearch) return true;
    const s = txSearch.toLowerCase();
    return (
      (tx.description && tx.description.toLowerCase().includes(s)) ||
      (tx.reference_id && tx.reference_id.toLowerCase().includes(s)) ||
      tx.type.toLowerCase().includes(s)
    );
  });

  // Export transactions to CSV
  const handleExportCSV = () => {
    if (transactions.length === 0) return;
    const headers = ['Date', 'Type', 'Amount', 'Balance After', 'Status', 'Reference ID', 'Description'];
    const rows = transactions.map(tx => [
      new Date(tx.created_at).toLocaleString('en-IN'),
      tx.type,
      tx.amount,
      tx.balance_after,
      tx.status,
      tx.reference_id || '',
      tx.description || ''
    ]);

    const csvContent = "data:text/csv;charset=utf-8,"
      + [headers.join(','), ...rows.map(e => e.map(val => `"${val}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `pingflow_billing_history_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Determine topup variables
  let topupCredits = 0;
  let topupBaseCost = 0;
  if (topupPreset === 499) {
    topupCredits = 2495;
    topupBaseCost = 499;
  } else if (topupPreset === 999) {
    topupCredits = 4995;
    topupBaseCost = 999;
  } else if (topupPreset === 2499) {
    topupCredits = 12495;
    topupBaseCost = 2499;
  } else {
    // Custom
    const entered = Math.max(100, parseInt(customCredits) || 100);
    topupCredits = entered;
    topupBaseCost = entered * 0.20;
  }

  const topupGST = topupBaseCost * 0.18;
  const topupTotalPayable = topupBaseCost + topupGST;

  // Plan recommendation trigger
  const usagePercentage = allocatedCredits > 0 ? ((allocatedCredits - wallet.monthly) / allocatedCredits) : 0;
  const showUpgradeRecommendation = currentTier === 'STARTER' && usagePercentage > 0.70;

  if (!isLoaded) {
    return (
      <div className="p-8 h-screen flex flex-col items-center justify-center bg-white text-gray-500">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin mb-4" />
        <span className="text-sm font-sans text-gray-400 font-medium">Securing billing gateway…</span>
      </div>
    );
  }

  if (!user) return null;

  return (
    <>
    <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />

    <main className="min-h-screen bg-gray-50 text-gray-900 py-12 px-6 lg:px-12 max-w-7xl mx-auto space-y-16 font-sans">

      {/* ── SECTION 1: HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-gray-200 pb-8">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-gray-900 flex items-center gap-2.5">
            Usage & Logs
          </h1>
          <p className="text-sm text-gray-500">
            View your monthly credits usage, dispatch analytics, and transaction history.
          </p>
        </div>
      </div>

      {/* ── SECTION 2: CREDIT WALLET OVERVIEW ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">

        {/* Card 1: Monthly Credits */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-3 text-gray-400 group-hover:text-primary-600 transition-colors">
            <CalendarDays className="w-4 h-4" />
          </div>
          <span className="text-xs text-gray-500 font-medium font-sans block mb-2">{currentTier} Plan Credits</span>
          <div className="flex items-baseline gap-1 mb-3">
            <span className="text-2xl font-bold tracking-tight text-gray-900 font-mono">{wallet.monthly.toLocaleString()}</span>
            <span className="text-xs text-gray-400 font-mono">/ {allocatedCredits.toLocaleString()} CR</span>
          </div>

          <div className="w-full bg-gray-100 h-1.5 rounded-full overflow-hidden mb-2">
            <div
              style={{ width: `${monthlyPercent}%` }}
              className="bg-primary-500 h-full rounded-full transition-all duration-500"
            />
          </div>
          <p className="text-xs text-gray-400">
            Resets automatically on 1st of month.
          </p>
        </div>

        {/* Card 2: Topup balance */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-3 text-gray-400 group-hover:text-primary-600 transition-colors">
            <Zap className="w-4 h-4" />
          </div>
          <span className="text-xs text-gray-500 font-medium font-sans block mb-2">Top-up credits</span>
          <div className="text-2xl font-bold tracking-tight text-gray-900 mb-3 font-mono">
            {wallet.topup.toLocaleString()} <span className="text-xs font-normal text-gray-400">CR</span>
          </div>
          <p className="text-xs text-gray-400 leading-normal pt-1.5 border-t border-gray-100">
            Never expires. Used as overflow backup.
          </p>
        </div>

        {/* Card 3: Used This Month */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-3 text-gray-400 group-hover:text-primary-600 transition-colors">
            <TrendingUp className="w-4 h-4" />
          </div>
          <span className="text-xs text-gray-500 font-medium font-sans block mb-2">Used this month</span>
          <div className="text-2xl font-bold tracking-tight text-gray-900 mb-3 font-mono">
            {messagesSentThisMonth.toLocaleString()} <span className="text-xs font-normal text-gray-400">CR</span>
          </div>
          <p className="text-xs text-gray-400 leading-normal pt-1.5 border-t border-gray-100">
            Aggregated across all dispatch channels.
          </p>
        </div>

        {/* Card 4: Total Available Credits */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-3 text-gray-400 group-hover:text-primary-600 transition-colors">
            <Activity className="w-4 h-4" />
          </div>
          <span className="text-xs text-gray-500 font-medium font-sans block mb-2">Total Available Credits</span>
          <div className="text-2xl font-bold tracking-tight text-gray-900 mb-3 font-mono">
            {totalAvailableCapacity.toLocaleString()} <span className="text-xs font-normal text-gray-400">msgs</span>
          </div>
          <p className="text-xs text-gray-400 leading-normal pt-1.5 border-t border-gray-100">
            Total delivery dispatches remaining.
          </p>
        </div>

      </div>

      {/* ── SECTION 4: LIVE USAGE ANALYTICS ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

        {/* Left: Stat breakdown */}
        <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-xs space-y-6 flex flex-col justify-between">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-success-500" /> Usage intelligence
            </h3>
            <p className="text-xs text-gray-500">Analytics synced directly with campaigns DB.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-0.5">
              <span className="text-xs text-gray-500 font-medium font-sans">Active campaigns</span>
              <p className="text-lg font-bold text-gray-900">{activeCampaignsCount}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-xs text-gray-500 font-medium font-sans">Delivery success</span>
              <p className="text-lg font-bold text-success-600">{successRate}%</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-xs text-gray-500 font-medium font-sans">Avg. daily dispatches</span>
              <p className="text-lg font-bold text-gray-900">{averageDailyUsage.toLocaleString()}</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-xs text-gray-500 font-medium font-sans">Peak day volume</span>
              <p className="text-lg font-bold text-gray-900">{peakDayCount.toLocaleString()}</p>
            </div>
          </div>

          {peakDayCount > 0 && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 flex items-center justify-between text-xs text-gray-600">
              <span>Peak day recorded on:</span>
              <strong className="text-gray-900">{peakDayName}</strong>
            </div>
          )}
        </div>

        {/* Right: Area Chart SVG */}
        <div className="lg:col-span-2 bg-white border border-gray-200 rounded-xl p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-gray-900">Daily dispatch volume</h4>
              <p className="text-xs text-gray-500">Messages processed over the last 7 days.</p>
            </div>
            <span className="text-xs font-sans text-gray-500 bg-gray-50 px-2.5 py-1 border border-gray-200 rounded-full">
              Real-time DB logs
            </span>
          </div>

          {/* Render premium SVG Area chart */}
          {dailyDispatches.reduce((a, b) => a + b, 0) === 0 ? (
            <div className="h-36 flex flex-col items-center justify-center text-gray-400 text-xs space-y-2 border border-gray-200 border-dashed rounded-lg bg-gray-50">
              <Info className="w-5 h-5 text-gray-300" />
              <span>No campaign activity logs in the last 7 days</span>
            </div>
          ) : (
            <div className="w-full pt-4">
              <svg className="w-full h-32 overflow-visible" viewBox="0 0 540 100">
                <defs>
                  <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.15" />
                    <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* Background Grid */}
                <line x1="0" y1="20" x2="540" y2="20" stroke="#e5e7eb" strokeDasharray="3 3" />
                <line x1="0" y1="60" x2="540" y2="60" stroke="#e5e7eb" strokeDasharray="3 3" />
                <line x1="0" y1="99" x2="540" y2="99" stroke="#e5e7eb" />

                {/* Compute polyline points */}
                {(() => {
                  const points = dailyDispatches
                    .map((val, idx) => `${(idx * 80) + 30},${90 - (val / maxDailyDispatch * 70)}`)
                    .join(' ');
                  const firstX = 30;
                  const lastX = (dailyDispatches.length - 1) * 80 + 30;

                  return (
                    <>
                      {/* Fill area */}
                      <path
                        d={`M ${firstX},99 L ${points} L ${lastX},99 Z`}
                        fill="url(#chartGrad)"
                      />
                      {/* Path border line */}
                      <polyline
                        fill="none"
                        stroke="#3B82F6"
                        strokeWidth="2.5"
                        points={points}
                      />
                      {/* Interactive dots */}
                      {dailyDispatches.map((val, idx) => (
                        <g key={idx} className="group/dot cursor-pointer">
                          <circle
                            cx={(idx * 80) + 30}
                            cy={90 - (val / maxDailyDispatch * 70)}
                            r="4.5"
                            fill="#ffffff"
                            stroke="#3B82F6"
                            strokeWidth="2.5"
                            className="transition-all duration-200 hover:scale-125"
                          />
                          {/* Tooltip on hover */}
                          <foreignObject
                            x={(idx * 80) - 20}
                            y={90 - (val / maxDailyDispatch * 70) - 32}
                            width="100"
                            height="30"
                            className="opacity-0 group-hover/dot:opacity-100 transition-opacity duration-200 pointer-events-none"
                          >
                            <div className="bg-white border border-gray-200 text-[9px] text-gray-900 text-center py-0.5 rounded shadow-lg font-sans">
                              {val.toLocaleString()} msgs
                            </div>
                          </foreignObject>
                        </g>
                      ))}
                    </>
                  );
                })()}
              </svg>

              {/* Labels */}
              <div className="flex justify-between text-[10px] text-gray-400 mt-2 px-6">
                {last7Days.map(date => {
                  const dObj = new Date(date);
                  return (
                    <span key={date}>
                      {dObj.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>



      {/* ── SECTION 5: TRANSACTION HISTORY ── */}
      <div className="space-y-6 pt-8 border-t border-gray-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-gray-900">Payment ledger & receipts</h2>
            <p className="text-sm text-gray-500">Audit log of account credit modifications and renewal events.</p>
          </div>

          <button
            onClick={handleExportCSV}
            className="bg-white border border-gray-300 hover:border-gray-400 text-gray-700 hover:text-gray-900 px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>

        {/* Filter and Search controls */}
        <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
            {['ALL', 'TOPUP', 'RESERVATION', 'REFUND', 'MONTHLY_RENEWAL'].map((filterVal) => {
              const labelMap: Record<string, string> = {
                ALL: 'All events',
                TOPUP: 'Top-ups',
                RESERVATION: 'Reservations',
                REFUND: 'Refunds',
                MONTHLY_RENEWAL: 'Renewals'
              };
              return (
                <button
                  key={filterVal}
                  onClick={() => {
                    setTxFilter(filterVal);
                    setTxPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap cursor-pointer border ${
                    txFilter === filterVal
                      ? 'bg-primary-50 border-primary-200 text-primary-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {labelMap[filterVal]}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              placeholder="Search ledger details..."
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              className="bg-white border border-gray-300 text-gray-900 text-sm rounded-lg pl-9 pr-4 py-2 w-full md:w-64 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
            />
          </div>
        </div>

        {/* Modern high-trust table */}
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 text-xs font-medium">
                <th className="px-6 py-3.5 font-medium">Date</th>
                <th className="px-6 py-3.5 font-medium">Type & reference</th>
                <th className="px-6 py-3.5 font-medium">Description</th>
                <th className="px-6 py-3.5 font-medium">Status</th>
                <th className="px-6 py-3.5 text-right font-medium">Credit impact</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100">
              {loadingTxs ? (
                <tr>
                  <td colSpan={5} className="text-center py-12 text-gray-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-primary-600" />
                    <span>Loading transaction logs…</span>
                  </td>
                </tr>
              ) : filteredTxs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-12 text-gray-400 space-y-2">
                    <AlertTriangle className="w-8 h-8 mx-auto text-gray-300" />
                    <p className="font-semibold text-gray-900">No ledger entries found</p>
                    <p className="text-xs">Any account transaction events will appear here.</p>
                  </td>
                </tr>
              ) : (
                filteredTxs.map((tx) => {

                  // Label translations
                  const typeLabelMap: Record<string, string> = {
                    TOPUP: 'Top-up Purchase',
                    RESERVATION: 'Credit Reservation',
                    RELEASE: 'Credit Release',
                    REFUND: 'Refund Credit',
                    MONTHLY_RENEWAL: 'Subscription Renewal',
                    ADMIN_ADJUSTMENT: 'Adjustment',
                    FAILED: 'Failed Transaction'
                  };

                  const isCredit = ['TOPUP', 'REFUND', 'RELEASE', 'MONTHLY_RENEWAL'].includes(tx.type);
                  const isDebit = tx.type === 'RESERVATION';

                  let badgeColor = 'text-gray-600 bg-gray-50 border-gray-200';
                  if (tx.status === 'VERIFIED' || tx.status === 'RELEASED') {
                    badgeColor = 'text-success-700 bg-success-50 border-success-200';
                  } else if (tx.status === 'RESERVED') {
                    badgeColor = 'text-primary-700 bg-primary-50 border-primary-200';
                  } else if (tx.status === 'FAILED') {
                    badgeColor = 'text-danger-700 bg-danger-50 border-danger-200';
                  }

                  return (
                    <tr key={tx.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 text-gray-600 whitespace-nowrap">
                        {new Date(tx.created_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>

                      <td className="px-6 py-4 space-y-0.5">
                        <div className="font-semibold text-gray-900">
                          {typeLabelMap[tx.type] || tx.type}
                        </div>
                        {tx.reference_id && (
                          <div className="text-[10px] text-gray-400 font-mono select-all">
                            Ref: {tx.reference_id}
                          </div>
                        )}
                      </td>

                      <td className="px-6 py-4 text-gray-600 max-w-xs truncate">
                        {tx.description}
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${badgeColor}`}>
                          {tx.status}
                        </span>
                      </td>

                      <td className={`px-6 py-4 text-right font-semibold whitespace-nowrap font-mono ${
                        isCredit ? 'text-success-600' : isDebit ? 'text-danger-600' : 'text-gray-600'
                      }`}>
                        {isCredit ? '+' : isDebit ? '-' : ''}
                        {Math.abs(tx.amount).toLocaleString()} CR
                        <div className="text-[10px] text-gray-400 font-normal font-sans mt-0.5">
                          Post-bal: {tx.balance_after.toLocaleString()} CR
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {/* Pagination Footer */}
          {txTotalPages > 1 && (
            <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between text-xs text-gray-500">
              <span>Page {txPage} of {txTotalPages}</span>
              <div className="flex gap-2">
                <button
                  disabled={txPage === 1}
                  onClick={() => setTxPage(p => Math.max(1, p - 1))}
                  className="bg-white border border-gray-300 px-3 py-1.5 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:border-gray-400 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  disabled={txPage === txTotalPages}
                  onClick={() => setTxPage(p => Math.min(txTotalPages, p + 1))}
                  className="bg-white border border-gray-300 px-3 py-1.5 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:border-gray-400 transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── FOOTER: COMPLIANCE & SECURITY TRUST INDICATORS ── */}
      <div className="mt-16 border-t border-gray-200 pt-8 flex flex-col md:flex-row justify-between items-center gap-6 text-xs text-gray-500 font-sans">
        <div className="flex flex-wrap items-center gap-6">
          <span className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary-500" /> SSL encrypted gateways
          </span>
          <span className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-primary-500" /> Atomic ledger safety
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-2 h-2 bg-success-500 rounded-full animate-pulse"></span>
          <span>Razorpay webhook listener: <strong className="text-success-600">Live</strong></span>
        </div>
      </div>

    </main>
    </>
  );
}
