'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { UserButton, useUser, SignOutButton } from '@clerk/nextjs';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  Users,
  Send,
  CreditCard,
  Settings,
  ShieldCheck,
  MessageSquare,
  TerminalSquare,
  Wallet,
  QrCode,
  History,
  Box,
  LogOut,
  Menu,
  X,
  HeadphonesIcon
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const adminNavItems = [
  { icon: Activity, label: 'Overview', href: '/admin' },
  { icon: Users, label: 'Users', href: '/admin/users' },
  { icon: Send, label: 'Campaigns', href: '/admin/campaigns' },
  { icon: History, label: 'Transactions', href: '/admin/ledger' },
  { icon: ShieldCheck, label: 'Sessions', href: '/admin/sessions' },
  { icon: TerminalSquare, label: 'Queues', href: '/admin/queues' },
  { icon: Settings, label: 'Settings', href: '/admin/settings' },
];

const userNavItems = [
  { icon: Activity, label: 'Overview', href: '/dashboard', group: 'Main' },
  { icon: History, label: 'My Campaigns', href: '/dashboard/campaigns', group: 'Main' },
  { icon: Box, label: 'Active Campaigns', href: '/dashboard/campaigns/active', group: 'Main' },
  { icon: Send, label: 'New Campaign', href: '/dashboard/campaigns/new', group: 'Main' },
  { icon: QrCode, label: 'WhatsApp Sessions', href: '/dashboard/link', group: 'Main' },
  { icon: TerminalSquare, label: 'Templates', href: '/dashboard/templates', group: 'Main' },
  { icon: Activity, label: 'Usage & Logs', href: '/dashboard/usage-and-logs', group: 'Billing' },
  { icon: Wallet, label: 'Credits & Plans', href: '/dashboard/buy-credits', group: 'Billing' },
  { icon: CreditCard, label: 'Subscription', href: '/dashboard/subscription', group: 'Billing' },
  { icon: Settings, label: 'Settings', href: '/dashboard/settings', group: 'Settings' },
  { icon: HeadphonesIcon, label: 'Support', href: '/dashboard/support', group: 'Settings' },
];

interface SidebarProps {
  role: 'admin' | 'user';
}

function SidebarContent({ role, onNavClick }: { role: 'admin' | 'user'; onNavClick?: () => void }) {
  const { user, isLoaded } = useUser();
  const pathname = usePathname();

  const isSuperAdmin = user?.primaryEmailAddress?.emailAddress?.toLowerCase() === 'kakkirenivishwas@gmail.com';

  let navItems = role === 'admin' ? [...adminNavItems] : [...userNavItems];

  if (role === 'admin') {
    navItems.unshift({ icon: MessageSquare, label: 'User Dashboard', href: '/dashboard?mode=user' });
  } else if (isSuperAdmin) {
    navItems.unshift({ icon: ShieldCheck, label: 'Admin Portal', href: '/admin', ...(navItems[0] as any).group ? { group: 'Main' } : {} });
  }

  const groups = role === 'user'
    ? ['Main', 'Billing', 'Settings'].map(g => ({
        label: g,
        items: navItems.filter((item: any) => item.group === g),
      }))
    : [{ label: role === 'admin' ? 'Administration' : 'Navigation', items: navItems }];

  return (
    <>
      {/* Platform Header */}
      <div className="px-5 py-5 flex items-center gap-2.5 border-b border-gray-100">
        <div className="w-7 h-7 flex items-center justify-center shrink-0">
          <img src="https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png" alt="Logo" className="w-full h-full object-contain" />
        </div>
        <div className="flex flex-col">
          <h1 className="text-[14px] font-semibold text-gray-900 leading-none">PingFlow</h1>
          <span className="text-[11px] text-gray-400 mt-0.5">
            {role === 'admin' ? 'Admin' : 'Dashboard'}
          </span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto space-y-5">
        {groups.map((group) => (
          <div key={group.label}>
            <span className="px-2 text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-1.5 block">
              {group.label}
            </span>
            <div className="space-y-0.5">
              {group.items.map((item: any) => {
                const isActive = pathname === item.href || (item.href !== '/dashboard' && item.href !== '/admin' && pathname.startsWith(item.href));
                return (
                  <a
                    key={item.label + item.href}
                    href={item.href}
                    onClick={onNavClick}
                    className={cn(
                      "flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-colors group text-[13px] font-medium",
                      isActive
                        ? "bg-primary-50 text-primary-700"
                        : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                    )}
                  >
                    <item.icon className={cn(
                      "w-4 h-4 shrink-0 transition-colors",
                      isActive ? "text-primary-600" : "text-gray-400 group-hover:text-gray-600"
                    )} strokeWidth={isActive ? 2 : 1.5} />
                    <span>{item.label}</span>
                  </a>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Connection Status */}
      <div className="px-5 py-2.5 border-t border-gray-100">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-success-500"></div>
          <span className="text-xs text-gray-400">Connected</span>
        </div>
      </div>

      {/* User Footer */}
      <div className="p-3 border-t border-gray-100 bg-gray-50/50">
        <div className="flex items-center justify-between gap-3 w-full">
          {isLoaded && user ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <UserButton
                  appearance={{
                    elements: {
                      avatarBox: "w-7 h-7 rounded-lg",
                      userButtonPopoverFooter: { display: "none" }
                    }
                  }}
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-[12px] font-medium text-gray-700 truncate leading-tight">
                    {user.fullName || 'User'}
                  </span>
                  <span className="text-[11px] text-gray-400 truncate">
                    {user.primaryEmailAddress?.emailAddress || ''}
                  </span>
                </div>
              </div>

              <SignOutButton redirectUrl="/sign-in">
                <button
                  className="p-1.5 text-gray-400 hover:text-danger-600 hover:bg-gray-100 rounded-md transition-all shrink-0"
                  title="Sign Out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </SignOutButton>
            </>
          ) : (
            <div className="flex items-center gap-2.5 w-full">
              <div className="w-7 h-7 rounded-lg bg-gray-200 animate-pulse"></div>
              <div className="flex flex-col gap-1 flex-1">
                <div className="w-16 h-2.5 bg-gray-200 rounded animate-pulse"></div>
                <div className="w-24 h-2 bg-gray-100 rounded animate-pulse"></div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function Sidebar({ role }: SidebarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    document.addEventListener('keydown', handleEscape);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [drawerOpen, closeDrawer]);

  return (
    <>
      {/* Desktop Sidebar — hidden below lg */}
      <aside className="hidden lg:flex w-[240px] h-screen bg-white border-r border-gray-200 flex-col fixed left-0 top-0 z-50">
        <SidebarContent role={role} />
      </aside>

      {/* Mobile Header — visible below lg */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-50 h-14 bg-white/95 backdrop-blur-sm border-b border-gray-200 flex items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 flex items-center justify-center shrink-0">
            <img src="https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png" alt="Logo" className="w-full h-full object-contain" />
          </div>
          <span className="text-[14px] font-semibold text-gray-900">PingFlow</span>
        </div>
        <button
          onClick={() => setDrawerOpen(true)}
          className="p-2 -mr-1 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Mobile Drawer Overlay */}
      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="lg:hidden fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px]"
              onClick={closeDrawer}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="lg:hidden fixed left-0 top-0 bottom-0 z-[70] w-[280px] bg-white shadow-float flex flex-col"
            >
              <div className="absolute right-3 top-3 z-10">
                <button
                  onClick={closeDrawer}
                  className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  aria-label="Close navigation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <SidebarContent role={role} onNavClick={closeDrawer} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
