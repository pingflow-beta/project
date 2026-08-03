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
import Link from 'next/link';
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

export default function BuyCreditsPage() {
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
        name: 'Sri Trilinga Technologies Private Limited',
        description: 'Ledger Topup Credits',
        order_id: data.order.orderId,
        handler: function (response: any) {
          setTopupState('VERIFYING');
        },
        prefill: {
          email: user?.primaryEmailAddress?.emailAddress,
        },
        theme: {
          color: '#128C7E' // WhatsApp Green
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
        name: 'Sri Trilinga Technologies Private Limited',
        description: `Upgrade to ${tier} Plan`,
        order_id: data.order.orderId,
        handler: function (response: any) {
          setTopupState('VERIFYING');
        },
        prefill: {
          email: user?.primaryEmailAddress?.emailAddress,
        },
        theme: {
          color: '#128C7E' // WhatsApp Green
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

      {/* ── SECTION 1: BILLING HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-gray-200 pb-8">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight text-gray-900 flex items-center gap-2.5">
            Billing & Plans
          </h1>
          <p className="text-sm text-gray-500">
            Manage your subscription tier, buy top-up credits, and view payment ledger logs.
          </p>
        </div>

        <div className="flex items-center gap-4 bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
          <Link 
            href="/dashboard/usage-and-logs" 
            className="flex items-center gap-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0"
          >
            <Activity className="w-3.5 h-3.5" /> Usage & Logs
          </Link>
          
          <div className="w-px h-8 bg-gray-200 hidden md:block"></div>

          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 font-medium font-sans">Active plan</span>
              <span className="inline-flex items-center bg-primary-50 text-primary-700 border border-primary-200 px-2.5 py-0.5 rounded-full text-xs font-medium">
                {currentTier}
              </span>
            </div>
            <p className="text-xs text-gray-400">
              {currentTier === 'STARTER' 
                ? (hasPurchaseHistory ? 'Free tier revoked due to prior purchase' : 'Free tier limitations applied') 
                : 'Renews on the 1st of the month'}
            </p>
          </div>
          {currentTier === 'STARTER' && !hasPurchaseHistory && (
            <button
              onClick={() => {
                const el = document.getElementById('pricing-comparison');
                el?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="bg-primary-600 hover:bg-primary-700 transition-colors text-white text-xs font-semibold px-4 py-1.5 rounded-lg cursor-pointer"
            >
              Upgrade
            </button>
          )}
        </div>
      </div>

      {/* ── SECTION 7: DYNAMIC RECOMMENDATION ENGINE ── */}
      {showUpgradeRecommendation && (
        <div className="bg-primary-50 border border-primary-200 rounded-xl p-5 flex items-start gap-4">
          <div className="bg-primary-100 p-2.5 rounded-lg text-primary-600 shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-gray-900">Upgrade to Scale suggested</h4>
            <p className="text-xs text-gray-600 leading-relaxed">
              You are currently utilizing {Math.round(usagePercentage * 100)}% of your Starter limits. Upgrade to the <strong className="text-primary-600">Scale Plan</strong> to access 10,000 monthly credits and connect up to 3 WhatsApp nodes without throttling.
            </p>
          </div>
        </div>
      )}


      {/* ── SECTION 3: SMART PLAN COMPARISON ── */}
      <div id="pricing-comparison" className="space-y-8 pt-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl font-semibold text-gray-900">Compare plans</h2>
          <p className="text-sm text-gray-500">
            Select a subscription tier to match your dispatch scaling needs. Standard and enterprise plans available.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {PLANS.map((plan) => {
            const isPlanCurrent = plan.name === currentTier;
            return (
              <div
                key={plan.name}
                className={`bg-white border ${plan.popular ? 'border-primary-500 shadow-lg' : 'border-gray-200'} rounded-xl p-8 relative flex flex-col justify-between group hover:border-gray-300 transition-all duration-300 shadow-xs`}
              >
                {plan.popular && (
                  <div className="absolute top-0 right-0 bg-primary-600 text-white px-3 py-1 rounded-bl-lg rounded-tr-xl text-[10px] font-bold tracking-wider">
                    Recommended
                  </div>
                )}

                <div className="space-y-6">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">{plan.name}</h3>
                    <p className="text-xs text-gray-500 mt-1">{plan.bestFor}</p>
                  </div>

                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-bold tracking-tight text-gray-900 font-mono">{plan.price}</span>
                    <span className="text-xs text-gray-400">{plan.priceSub}</span>
                  </div>

                  {/* Allocated credits details */}
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 flex items-center gap-3">
                    <div className="bg-primary-50 p-2 rounded text-primary-600">
                      <Wallet className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium font-sans">Allocated quota</p>
                      <p className="text-sm font-bold text-gray-900 font-mono">{plan.credits.toLocaleString()} CR / mo</p>
                    </div>
                  </div>

                  {/* Feature lists */}
                  <ul className="space-y-3.5 text-xs text-gray-600">
                    {plan.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <Check className="w-4 h-4 text-success-500 shrink-0 mt-0.5" />
                        <span>
                          {plan.name === 'STARTER' && hasPurchaseHistory && feature === 'PingFlow Watermark Enforced' 
                            ? 'No Watermarks (Premium perk)' 
                            : feature}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-8">
                  <button
                    onClick={() => {
                      if (!isPlanCurrent && plan.name !== 'STARTER') {
                        handleUpgradePlan(plan.name);
                      }
                    }}
                    disabled={isPlanCurrent || plan.name === 'STARTER' || topupState !== 'IDLE'}
                    className={`w-full py-3 rounded-lg text-sm font-semibold transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                      isPlanCurrent || plan.name === 'STARTER'
                        ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                        : plan.popular
                        ? 'bg-primary-600 hover:bg-primary-700 text-white shadow-lg'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                    }`}
                  >
                    {isPlanCurrent || plan.name === 'STARTER'
                        ? 'Current tier' 
                        : plan.cta}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── SECTION 6: TOPUP EXPERIENCE ── */}
      <div className="bg-white border border-gray-200 rounded-xl p-8 shadow-xs space-y-8">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Purchase top-up credits</h2>
          <p className="text-sm text-gray-500 mt-1">
            Ran out of quota? Buy rollover credits that never expire at a standard flat rate of <strong className="text-gray-900">₹0.20 per credit</strong>.
          </p>
        </div>

        {/* Preset Packs Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">

          {/* Pack 1 */}
          <div
            onClick={() => setTopupPreset(499)}
            className={`border rounded-xl p-5 cursor-pointer transition-all ${
              topupPreset === 499
                ? 'border-primary-500 bg-primary-50'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <div className="flex justify-between items-start mb-4">
              <span className="text-xs font-semibold text-gray-600">Starter Pack</span>
              <input
                type="radio"
                checked={topupPreset === 499}
                onChange={() => setTopupPreset(499)}
                className="accent-primary-600 cursor-pointer"
              />
            </div>
            <div className="text-2xl font-bold text-gray-900 mb-1 font-mono">₹499</div>
            <p className="text-xs text-gray-500 font-medium mb-3 font-mono">~2,495 Credits</p>
            <span className="inline-flex items-center text-xs text-primary-700 bg-primary-50 border border-primary-200 px-2.5 py-0.5 rounded-full font-medium">
              ₹0.20 / credit
            </span>
          </div>

          {/* Pack 2 */}
          <div
            onClick={() => setTopupPreset(999)}
            className={`border rounded-xl p-5 cursor-pointer transition-all ${
              topupPreset === 999
                ? 'border-primary-500 bg-primary-50'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <div className="flex justify-between items-start mb-4">
              <span className="text-xs font-semibold text-gray-600">Growth Pack</span>
              <input
                type="radio"
                checked={topupPreset === 999}
                onChange={() => setTopupPreset(999)}
                className="accent-primary-600 cursor-pointer"
              />
            </div>
            <div className="text-2xl font-bold text-gray-900 mb-1 font-mono">₹999</div>
            <p className="text-xs text-gray-500 font-medium mb-3 font-mono">~4,995 Credits</p>
            <span className="inline-flex items-center text-xs text-primary-700 bg-primary-50 border border-primary-200 px-2.5 py-0.5 rounded-full font-medium">
              ₹0.20 / credit
            </span>
          </div>

          {/* Pack 3 */}
          <div
            onClick={() => setTopupPreset(2499)}
            className={`border rounded-xl p-5 cursor-pointer transition-all ${
              topupPreset === 2499
                ? 'border-primary-500 bg-primary-50'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <div className="flex justify-between items-start mb-4">
              <span className="text-xs font-semibold text-gray-600">Scale Pack</span>
              <input
                type="radio"
                checked={topupPreset === 2499}
                onChange={() => setTopupPreset(2499)}
                className="accent-primary-600 cursor-pointer"
              />
            </div>
            <div className="text-2xl font-bold text-gray-900 mb-1 font-mono">₹2,499</div>
            <p className="text-xs text-gray-500 font-medium mb-3 font-mono">~12,495 Credits</p>
            <span className="inline-flex items-center text-xs text-primary-700 bg-primary-50 border border-primary-200 px-2.5 py-0.5 rounded-full font-medium">
              ₹0.20 / credit
            </span>
          </div>

          {/* Option 4: Custom */}
          <div
            onClick={() => setTopupPreset('custom')}
            className={`border rounded-xl p-5 cursor-pointer transition-all ${
              topupPreset === 'custom'
                ? 'border-primary-500 bg-primary-50'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <div className="flex justify-between items-start mb-3">
              <span className="text-xs font-semibold text-gray-600">Custom Volume</span>
              <input
                type="radio"
                checked={topupPreset === 'custom'}
                onChange={() => setTopupPreset('custom')}
                className="accent-primary-600 cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-white border border-gray-300 rounded-lg px-2 py-1 mb-1">
              <input
                type="number"
                min="100"
                step="50"
                value={customCredits}
                disabled={topupPreset !== 'custom'}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setCustomCredits(e.target.value)}
                className="bg-transparent border-none text-gray-900 text-sm font-bold w-full focus:outline-none placeholder-gray-300 text-right font-mono"
                placeholder="1000"
              />
              <span className="text-xs text-gray-400 font-mono">CR</span>
            </div>
            <p className="text-xs text-gray-400 font-medium">Min. 100 credits</p>
          </div>

        </div>

        {/* GST breakdown & billing confirmation */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-6 bg-gray-50 border border-gray-200 rounded-xl p-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-xs font-medium text-gray-600">
            <div className="space-y-1">
              <span className="text-xs text-gray-500 font-medium font-sans">Total credits</span>
              <p className="text-base font-bold text-gray-900 font-mono">{topupCredits.toLocaleString()} CR</p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-gray-500 font-medium font-sans">Base cost</span>
              <p className="text-base font-bold text-gray-900 font-mono">₹{topupBaseCost.toFixed(2)}</p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-gray-500 font-medium font-sans">GST (18%)</span>
              <p className="text-base font-bold text-gray-900 font-mono">₹{topupGST.toFixed(2)}</p>
            </div>
            <div className="space-y-1 border-t sm:border-t-0 sm:border-l border-gray-200 pt-2 sm:pt-0 sm:pl-6">
              <span className="text-xs text-primary-600 font-semibold font-sans">Total payable</span>
              <p className="text-base font-bold text-primary-700 font-mono">₹{topupTotalPayable.toFixed(2)}</p>
            </div>
          </div>

          <div className="flex flex-col gap-2 shrink-0 md:w-64">
            <button
              onClick={() => triggerTopupPayment(topupTotalPayable)}
              disabled={topupState !== 'IDLE'}
              className="bg-primary-600 hover:bg-primary-700 transition-all font-semibold text-white px-6 py-3 rounded-lg text-sm shadow-lg cursor-pointer flex items-center justify-center gap-2"
            >
              {topupState === 'IDLE' && 'Proceed to pay'}
              {topupState === 'GENERATING' && <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Preparing…</>}
              {topupState === 'AWAITING' && 'Open payment modal'}
              {topupState === 'VERIFYING' && <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Syncing balance…</>}
              {topupState === 'CONFIRMED' && <><CheckCircle2 className="w-3.5 h-3.5 text-success-500" /> Payment secured</>}
              {topupState === 'ERROR' && 'Retry transaction'}
            </button>
            {topupState === 'ERROR' && (
              <p className="text-xs text-danger-600 font-medium text-center">{errorMessage}</p>
            )}
          </div>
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
