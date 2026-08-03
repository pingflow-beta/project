'use client';

import { useUser, useAuth } from '@clerk/nextjs';
import { useState, useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { StatsCard } from '@/components/StatsCard';
import { useNotifications } from '@/components/GlobalNotificationProvider';
import { Send, Wallet, QrCode, Clock, ArrowUpRight, Activity, Zap, Shield } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function UserDashboard() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const { wallet } = useNotifications();
  const router = useRouter();
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (isLoaded && user) {
      const email = user.primaryEmailAddress?.emailAddress?.toLowerCase() || '';
      if (email === 'kakkirenivishwas@gmail.com' && !window.location.search.includes('mode=user')) {
        router.push('/admin');
      }
    }
  }, [isLoaded, user, router]);

  const [stats, setStats] = useState({
    credits: 0,
    messagesSent: 0,
    activeCampaigns: 0,
    whatsappStatus: 'Loading...',
    activeSessions: 0
  });

  const [recentActivity, setRecentActivity] = useState<{ text: string; time: string; type: 'campaign' | 'wallet' | 'session' | 'system' }[]>([]);
  const [planTier, setPlanTier] = useState<string>('STARTER');
  const [hasPurchaseHistory, setHasPurchaseHistory] = useState<boolean>(false);

  const fetchStats = useCallback(async () => {
    if (!user) return;
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/dashboard', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const contentType = res.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        const data = await res.json();
        setStats(data);
      } else {
        setStats(prev => ({ ...prev, whatsappStatus: 'Offline' }));
      }
    } catch {
      setStats(prev => ({ ...prev, whatsappStatus: 'Connection Error' }));
    }
  }, [user, getToken]);

  const fetchSubscription = useCallback(async () => {
    if (!user) return;
    try {
      const token = await getToken();
      const res = await fetch('/api-backend/billing/subscription', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setPlanTier(data.policy?.tier || 'STARTER');
        if (data.hasPurchaseHistory) setHasPurchaseHistory(true);
      }
    } catch { /* silent */ }
  }, [user, getToken]);

  useEffect(() => {
    if (isLoaded && user) {
      fetchStats();
      fetchSubscription();
    }
  }, [isLoaded, user, fetchStats, fetchSubscription]);

  // Realtime socket for dashboard live updates
  useEffect(() => {
    if (!user) return;
    let socket: Socket;

    const init = async () => {
      const token = await getToken();
      if (!token) return;
      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token },
        reconnection: true,
      });
      socketRef.current = socket;

      socket.on('campaign_completed', (payload: any) => {
        setStats(prev => ({ ...prev, activeCampaigns: Math.max(0, prev.activeCampaigns - 1) }));
        setRecentActivity(prev => [{
          text: `Campaign "${payload.campaignName}" completed — ${payload.sent} sent`,
          time: 'just now',
          type: 'campaign'
        }, ...prev.slice(0, 4)]);
      });

      socket.on('wallet_updated', () => {
        fetchStats();
        setRecentActivity(prev => [{
          text: 'Wallet balance updated',
          time: 'just now',
          type: 'wallet'
        }, ...prev.slice(0, 4)]);
      });

      socket.on('session_connected', (payload: any) => {
        setStats(prev => ({ ...prev, whatsappStatus: 'Connected', activeSessions: prev.activeSessions + 1 }));
        setRecentActivity(prev => [{
          text: `Session ${payload.sessionId?.slice(0, 8)} connected`,
          time: 'just now',
          type: 'session'
        }, ...prev.slice(0, 4)]);
      });
    };

    init();
    return () => { socket?.disconnect(); };
  }, [user, getToken, fetchStats]);

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-gray-400">
          <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span className="text-sm text-gray-500">Loading...</span>
        </div>
      </div>
    );
  }

  const totalCredits = wallet ? (wallet.monthly + wallet.topup) : (stats?.credits ?? 0);
  const creditsLow = totalCredits > 0 && totalCredits < 50;

  const firstName = user?.firstName || user?.fullName?.split(' ')[0] || 'there';

  const TIER_BADGE: Record<string, string> = {
    STARTER: 'bg-gray-100 text-gray-600',
    SCALE: 'bg-primary-50 text-primary-700',
    GROWTH: 'bg-success-50 text-success-700',
    ENTERPRISE: 'bg-purple-50 text-purple-700',
  };

  const endOfMonth = new Date();
  endOfMonth.setMonth(endOfMonth.getMonth() + 1);
  endOfMonth.setDate(0);
  const expirationStr = endOfMonth.toLocaleDateString();

  return (
    <main className="min-h-screen bg-gray-50 p-8 text-gray-600 font-sans">

      {/* ── Header ────────────────────────────────────────────────── */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-10 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-gray-900">Dashboard</h2>
          <div className="text-gray-500 text-sm mt-1">
            Welcome back, <span className="text-primary-600 font-semibold">{firstName}</span>
            <span className={`ml-3 text-xs px-2.5 py-0.5 rounded-full font-medium inline-flex items-center ${TIER_BADGE[planTier] || TIER_BADGE.STARTER}`}>
              {planTier.charAt(0) + planTier.slice(1).toLowerCase()}
            </span>
            {planTier === 'STARTER' && (
              <Link href="/dashboard/buy-credits" className="ml-3 text-xs px-3 py-1 rounded-full font-medium inline-flex items-center bg-primary-600 text-white hover:bg-primary-700 transition-colors shadow-sm cursor-pointer">
                Upgrade <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Link>
            )}
          </div>
        </div>

        {/* Realtime Wallet Chip */}
        <div className="flex items-center gap-3">
          {wallet && (
            <div className={`bg-white px-4 py-2.5 rounded-xl border flex items-center gap-3 text-sm transition-all ${creditsLow ? 'border-warning-500/40 shadow-sm' : 'border-gray-200 shadow-xs'}`}>
              <Wallet className={`w-4 h-4 ${creditsLow ? 'text-warning-500' : 'text-primary-600'}`} />
              <div className="flex flex-col gap-0">
                <div className="flex items-center gap-2">
                  <span className="text-gray-500">Monthly</span>
                  <span className="text-gray-900 font-semibold">{(wallet.monthly ?? 0).toLocaleString()}</span>
                  <span className="text-gray-300">·</span>
                  <span className="text-gray-500">Top-up</span>
                  <span className="text-primary-600 font-semibold">{(wallet.topup ?? 0).toLocaleString()}</span>
                </div>
                {creditsLow && (
                  <span className="text-xs text-warning-600">Low balance</span>
                )}
              </div>
            </div>
          )}
          {!wallet && (
            <div className="bg-white px-4 py-2.5 rounded-xl border border-gray-200 shadow-xs flex items-center gap-2 text-sm">
              <Wallet className="w-4 h-4 text-primary-600" />
              <span className="text-gray-500">Credits:</span>
              <span className="text-gray-900 font-semibold">{(stats?.credits ?? 0).toLocaleString()}</span>
            </div>
          )}
        </div>
      </header>

      {/* ── Stats Grid ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
        <StatsCard
          label="Available Balance"
          value={`${(totalCredits ?? 0).toLocaleString()} CR`}
          icon={Wallet}
          trend={
            wallet?.nextExpiringDate 
              ? `${wallet.nextExpiringAmount} expiring on ${new Date(wallet.nextExpiringDate).toLocaleDateString()}`
              : (planTier === 'STARTER' && wallet 
                  ? (hasPurchaseHistory ? 'Free tier revoked (purchase history)' : `${50 - (wallet.monthly || 0)} utilised, ${wallet.monthly || 0} remaining (Resets ${expirationStr})`) 
                  : (creditsLow ? 'Low' : 'Stable'))
          }
          trendUp={!creditsLow}
          color={creditsLow ? 'orange' : 'blue'}
          href="/dashboard/buy-credits"
        />
        <StatsCard
          label="Messages Sent"
          value={(stats?.messagesSent ?? 0).toLocaleString()}
          icon={Send}
          trend="All time"
          trendUp={true}
          color="green"
        />
        <StatsCard
          label="Active Campaigns"
          value={(stats?.activeCampaigns ?? 0).toString()}
          icon={Clock}
          trend="Active"
          trendUp={(stats?.activeCampaigns ?? 0) > 0}
          color="orange"
          href="/dashboard/campaigns"
        />
        <StatsCard
          label="WhatsApp Status"
          value={stats?.whatsappStatus === 'Connected' ? 'Connected' : (stats?.whatsappStatus || 'Loading...')}
          icon={QrCode}
          trend={stats?.whatsappStatus === 'Connected' ? 'Online' : 'Setup needed'}
          trendUp={stats?.whatsappStatus === 'Connected'}
          color={stats?.whatsappStatus === 'Connected' ? 'green' : 'red'}
          href="/dashboard/link"
        />
      </div>

      {/* ── Quick Actions + Activity ──────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

        {/* Action: Link Session */}
        <Link
          href="/dashboard/link"
          className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 hover:border-gray-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="w-10 h-10 bg-primary-50 rounded-xl flex items-center justify-center mb-4">
              <QrCode className="w-5 h-5 text-primary-600" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900 mb-2">Connect WhatsApp</h3>
            <p className="text-gray-500 text-sm leading-relaxed mb-6">Link your WhatsApp device to start sending messages and running campaigns.</p>
          </div>
          <span className="text-sm font-medium text-primary-600 flex items-center gap-1.5 group-hover:text-primary-700 transition-colors">
            Get started <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        {/* Action: Dispatch Campaign */}
        <Link
          href="/dashboard/campaigns/new"
          className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 hover:border-gray-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div>
            <div className="w-10 h-10 bg-success-50 rounded-xl flex items-center justify-center mb-4">
              <Send className="w-5 h-5 text-success-600" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900 mb-2">Create Campaign</h3>
            <p className="text-gray-500 text-sm leading-relaxed mb-6">Upload your contacts and message template to send bulk WhatsApp messages.</p>
          </div>
          <span className="text-sm font-medium text-success-600 flex items-center gap-1.5 group-hover:text-success-700 transition-colors">
            Get started <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        {/* Live Activity Feed */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 flex flex-col">
          <div className="flex items-center gap-2 mb-4">
            <Activity className="w-4 h-4 text-primary-600" />
            <span className="text-sm font-semibold text-gray-900">Recent Activity</span>
          </div>
          {recentActivity.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-4">
              <Zap className="w-8 h-8 text-gray-200 mb-2" />
              <p className="text-gray-400 text-sm">No recent events</p>
              <p className="text-gray-400 text-xs mt-1">Events will appear here in real time</p>
            </div>
          ) : (
            <div className="flex-1 space-y-3">
              {recentActivity.map((evt, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                    evt.type === 'campaign' ? 'bg-success-500' :
                    evt.type === 'wallet'   ? 'bg-primary-500' :
                    evt.type === 'session'  ? 'bg-purple-500' : 'bg-gray-300'
                  }`} />
                  <div>
                    <p className="text-sm text-gray-600 leading-snug">{evt.text}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{evt.time}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <Link href="/dashboard/campaigns" className="mt-4 text-sm font-medium text-gray-500 hover:text-gray-700 flex items-center gap-1 transition-colors">
            View all campaigns <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </main>
  );
}
