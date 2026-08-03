'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';
import {
  ArrowDownLeft, ArrowUpRight, Lock, RefreshCw, Zap,
  AlertTriangle, CheckCircle2, Clock, Download, Filter,
  Loader2, CalendarDays, Shield, Activity, ChevronDown
} from 'lucide-react';

// ─── Types ──────────────────────────────────────────────────────────────────

type TxType =
  | 'TOPUP' | 'RESERVATION' | 'RELEASE' | 'REFUND'
  | 'MONTHLY_RENEWAL' | 'ADMIN_ADJUSTMENT' | 'FAILED';

type TxStatus =
  | 'VERIFIED' | 'PROCESSING' | 'RESERVED' | 'RELEASED'
  | 'REFUNDED' | 'FAILED' | 'PENDING_VERIFICATION';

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

interface Pagination {
  page: number;
  pages: number;
  total: number;
  hasMore: boolean;
}

// ─── Config Maps ─────────────────────────────────────────────────────────────

const TYPE_CONFIG: Record<TxType, { label: string; icon: React.ReactNode; color: string; direction: 'credit' | 'debit' | 'neutral' }> = {
  TOPUP:            { label: 'Topup',           icon: <ArrowDownLeft className="w-4 h-4" />,      color: 'text-success-600',  direction: 'credit'  },
  MONTHLY_RENEWAL:  { label: 'Monthly renewal', icon: <RefreshCw className="w-3.5 h-3.5" />,     color: 'text-primary-600',  direction: 'credit'  },
  RELEASE:          { label: 'Released',         icon: <ArrowDownLeft className="w-4 h-4" />,      color: 'text-teal-600',     direction: 'credit'  },
  REFUND:           { label: 'Refund',           icon: <ArrowDownLeft className="w-4 h-4" />,      color: 'text-warning-600',  direction: 'credit'  },
  RESERVATION:      { label: 'Reserved',         icon: <Lock className="w-3.5 h-3.5" />,           color: 'text-warning-700',  direction: 'debit'   },
  ADMIN_ADJUSTMENT: { label: 'Adjustment',       icon: <Zap className="w-3.5 h-3.5" />,            color: 'text-violet-600',   direction: 'neutral' },
  FAILED:           { label: 'Failed',           icon: <AlertTriangle className="w-3.5 h-3.5" />,  color: 'text-danger-600',   direction: 'debit'   },
};

const STATUS_CONFIG: Record<TxStatus, { label: string; bg: string; text: string; dot: string }> = {
  VERIFIED:             { label: 'Verified',   bg: 'bg-success-50',  text: 'text-success-700',  dot: 'bg-success-500' },
  PROCESSING:           { label: 'Processing', bg: 'bg-primary-50',  text: 'text-primary-700',  dot: 'bg-primary-500 animate-pulse' },
  RESERVED:             { label: 'Reserved',   bg: 'bg-warning-50',  text: 'text-warning-700',  dot: 'bg-warning-500' },
  RELEASED:             { label: 'Released',   bg: 'bg-teal-50',     text: 'text-teal-700',     dot: 'bg-teal-500' },
  REFUNDED:             { label: 'Refunded',   bg: 'bg-warning-50',  text: 'text-warning-700',  dot: 'bg-warning-500' },
  FAILED:               { label: 'Failed',     bg: 'bg-danger-50',   text: 'text-danger-700',   dot: 'bg-danger-500' },
  PENDING_VERIFICATION: { label: 'Verifying',  bg: 'bg-warning-50',  text: 'text-warning-700',  dot: 'bg-warning-500 animate-pulse' },
};

const FILTERS: { label: string; value: string }[] = [
  { label: 'All events',       value: 'ALL' },
  { label: 'Topups',           value: 'TOPUP' },
  { label: 'Reservations',     value: 'RESERVATION' },
  { label: 'Refunds',          value: 'REFUND' },
  { label: 'Monthly renewal',  value: 'MONTHLY_RENEWAL' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString())     return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function groupByDate(txs: Transaction[]): Record<string, Transaction[]> {
  return txs.reduce((acc, tx) => {
    const key = formatDate(tx.created_at);
    if (!acc[key]) acc[key] = [];
    acc[key].push(tx);
    return acc;
  }, {} as Record<string, Transaction[]>);
}

function shortRef(ref: string | null): string {
  if (!ref) return '';
  return ref.length > 16 ? `${ref.slice(0, 8)}…${ref.slice(-4)}` : ref;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: TxStatus }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.PROCESSING;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium font-sans ${cfg.bg} ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function AmountChip({ type, amount }: { type: TxType; amount: number }) {
  const cfg = TYPE_CONFIG[type];
  const sign = cfg?.direction === 'credit' ? '+' : cfg?.direction === 'debit' ? '−' : '±';
  const color = cfg?.direction === 'credit' ? 'text-success-600' : cfg?.direction === 'debit' ? 'text-danger-600' : 'text-gray-500';
  return (
    <span className={`font-mono font-semibold text-sm tabular-nums ${color}`}>
      {sign}{Math.abs(amount).toLocaleString()} CR
    </span>
  );
}

function TransactionRow({ tx }: { tx: Transaction }) {
  const typeCfg = TYPE_CONFIG[tx.type] || TYPE_CONFIG.FAILED;
  const [copied, setCopied] = useState(false);

  const handleCopyRef = () => {
    if (!tx.reference_id) return;
    navigator.clipboard.writeText(tx.reference_id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex items-start gap-4 px-6 py-4 border-b border-gray-100 hover:bg-gray-50 transition-colors group">
      {/* Icon */}
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center bg-gray-100 border border-gray-200 shrink-0 mt-0.5 ${typeCfg.color}`}>
        {typeCfg.icon}
      </div>

      {/* Main content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {/* Event type + description */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-xs font-medium font-sans ${typeCfg.color}`}>
                {typeCfg.label}
              </span>
              {tx.campaign_id && (
                <span className="text-[10px] font-mono text-gray-500 bg-gray-50 border border-gray-200 px-1.5 py-0.5 rounded">
                  CPN
                </span>
              )}
              <StatusBadge status={tx.status} />
            </div>
            <p className="text-gray-600 text-sm mt-0.5 leading-snug truncate font-sans">
              {tx.description || 'No description'}
            </p>

            {/* Reference + Balance after */}
            <div className="flex items-center gap-3 mt-1 flex-wrap">
              {tx.reference_id && (
                <button
                  onClick={handleCopyRef}
                  className="flex items-center gap-1 text-[10px] font-mono text-gray-500 hover:text-gray-700 transition-colors"
                  title="Copy reference ID"
                >
                  {copied ? (
                    <><CheckCircle2 className="w-3 h-3 text-success-500" /> Copied</>
                  ) : (
                    <><Shield className="w-3 h-3" /> {shortRef(tx.reference_id)}</>
                  )}
                </button>
              )}
              <span className="text-[10px] font-mono text-gray-500">
                Balance after: <span className="text-gray-500">{(tx.balance_after || 0).toLocaleString()} CR</span>
              </span>
            </div>
          </div>

          {/* Amount + time */}
          <div className="text-right shrink-0">
            <AmountChip type={tx.type} amount={tx.amount} />
            <p className="text-[10px] font-sans text-gray-400 mt-1">{formatTime(tx.created_at)}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function TransactionHistoryPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [liveFlash, setLiveFlash] = useState<string | null>(null); // realtime event notification
  const socketRef = useRef<Socket | null>(null);
  const currentPage = useRef(1);

  // ── Fetch transactions from backend ────────────────────────────
  const fetchTransactions = useCallback(async (page = 1, append = false) => {
    if (!user) return;
    if (page === 1) setLoading(true);
    else setLoadingMore(true);

    try {
      const token = await getToken();
      const url = `/api-backend/billing/transactions?page=${page}&limit=25&type=${filter}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();

      if (data.success) {
        setTransactions(prev => append ? [...prev, ...(data.transactions || [])] : (data.transactions || []));
        setPagination(data.pagination);
        currentPage.current = page;
      }
    } catch (err) {
      console.error('[Ledger] fetch failed:', err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [user, getToken, filter]);

  // ── Initial load + filter changes ─────────────────────────────────
  useEffect(() => {
    fetchTransactions(1, false);
  }, [fetchTransactions]);

  // ── WebSocket: listen for new transaction events ───────────────────
  useEffect(() => {
    if (!user) return;
    let socket: Socket;

    const init = async () => {
      const token = await getToken();
      if (!token) return;

      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', {
        auth: { token },
        reconnection: true,
        reconnectionDelay: 2000,
      });

      socketRef.current = socket;

      // When a new transaction is confirmed, prepend it live
      socket.on('transaction_created', (tx: Transaction) => {
        setTransactions(prev => [tx, ...prev]);
        setLiveFlash(tx.description || 'Ledger updated');
        setTimeout(() => setLiveFlash(null), 4000);
      });

      // When wallet is updated (topup confirmed) — refresh ledger
      socket.on('wallet_updated', () => {
        fetchTransactions(1, false);
        setLiveFlash('Wallet synchronized');
        setTimeout(() => setLiveFlash(null), 4000);
      });
    };

    init();
    return () => { socket?.disconnect(); };
  }, [user, getToken, fetchTransactions]);

  // ── Load more ──────────────────────────────────────────────────────
  const handleLoadMore = () => {
    if (pagination?.hasMore && !loadingMore) {
      fetchTransactions(currentPage.current + 1, true);
    }
  };

  if (!isLoaded) {
    return (
      <div className="p-8 h-screen flex flex-col items-center justify-center bg-white">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin mb-3" />
        <span className="text-sm font-sans text-gray-500">Loading transactions…</span>
      </div>
    );
  }

  if (!user) return null;

  const grouped = groupByDate(transactions);
  const dateGroups = Object.keys(grouped);

  return (
    <main className="p-8 max-w-5xl mx-auto select-none bg-gray-50 min-h-screen">

      {/* ── Header ────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 border-b border-gray-200 pb-7">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 font-sans">Transaction history</h1>
          <p className="text-gray-500 text-sm mt-1 font-sans">
            Chronological audit trail of all credit events.
            {pagination && <span className="font-mono text-gray-400 ml-2">({pagination.total.toLocaleString()} total)</span>}
          </p>
        </div>

        {/* Export button */}
        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium font-sans text-gray-700 hover:bg-gray-50 transition-colors">
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* ── Live Event Flash ───────────────────────────────────────── */}
      {liveFlash && (
        <div className="mb-6 flex items-center gap-2 px-4 py-2.5 bg-success-50 border border-success-200 rounded-xl text-success-700 text-sm font-sans font-medium animate-pulse">
          <CheckCircle2 className="w-4 h-4" />
          Ledger synced · {liveFlash}
        </div>
      )}

      {/* ── Filters ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        <Filter className="w-4 h-4 text-gray-400 shrink-0" />
        {FILTERS.map(f => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium font-sans transition-all border ${
              filter === f.value
                ? 'bg-primary-50 border-primary-200 text-primary-700'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* ── Ledger Table ───────────────────────────────────────────── */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">

        {/* Table header */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-gray-200 bg-gray-50">
          <span className="text-xs font-medium font-sans text-gray-500">Event / Description</span>
          <span className="text-xs font-medium font-sans text-gray-500">Amount</span>
        </div>

        {/* Loading state */}
        {loading ? (
          <div className="p-20 flex flex-col items-center gap-3 bg-white">
            <Loader2 className="w-7 h-7 animate-spin text-primary-600" />
            <span className="text-sm font-sans text-gray-500">Fetching transactions…</span>
          </div>
        ) : transactions.length === 0 ? (
          <div className="m-6 p-16 flex flex-col items-center gap-3 border border-dashed border-gray-300 rounded-xl bg-gray-50">
            <CalendarDays className="w-10 h-10 text-gray-300" />
            <p className="text-sm font-medium font-sans text-gray-500">No transactions found</p>
            <p className="text-sm text-gray-400 font-sans">Credit events will appear here in real-time.</p>
          </div>
        ) : (
          <>
            {dateGroups.map(dateLabel => (
              <div key={dateLabel}>
                {/* Date group header */}
                <div className="px-6 py-2.5 flex items-center gap-3 bg-gray-50 border-b border-gray-200 sticky top-0 z-10">
                  <CalendarDays className="w-3.5 h-3.5 text-gray-400" />
                  <span className="text-xs font-medium font-sans text-gray-500">{dateLabel}</span>
                  <span className="text-xs font-sans text-gray-400">({grouped[dateLabel].length} event{grouped[dateLabel].length !== 1 ? 's' : ''})</span>
                </div>

                {/* Transactions for this date */}
                {grouped[dateLabel].map(tx => (
                  <TransactionRow key={tx.id} tx={tx} />
                ))}
              </div>
            ))}

            {/* Load More */}
            {pagination?.hasMore && (
              <div className="p-6 flex justify-center border-t border-gray-200">
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="flex items-center gap-2 px-6 py-2.5 bg-white border border-gray-300 rounded-lg text-sm font-medium font-sans text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  {loadingMore
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</>
                    : <><ChevronDown className="w-4 h-4" /> Load more ({(pagination.total - transactions.length).toLocaleString()} remaining)</>
                  }
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Footer ────────────────────────────────────────────────── */}
      <p className="mt-6 text-center text-xs text-gray-400 font-sans">
        Append-only ledger · Real-time sync active
      </p>
    </main>
  );
}
