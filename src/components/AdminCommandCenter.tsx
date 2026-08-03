'use client';

/**
 * AdminCommandCenter
 *
 * Top-level shell that unifies the Telemetry Matrix (observability)
 * and the Control Plane (operational interventions) under a single,
 * incident-optimized tabbed interface.
 *
 * Tab philosophy:
 *   - TELEMETRY tab: passive observation, "quiet unless critical"
 *   - CONTROL PLANE tab: active interventions, always accessible
 */

import React, { useState, useEffect } from 'react';
import { Activity, Shield } from 'lucide-react';
import { AdminDashboardClient } from './AdminDashboardClient';
import { AdminControlPlane } from './AdminControlPlane';

const TABS = [
  { id: 'telemetry',     label: 'Telemetry',     icon: Activity, description: 'Realtime infrastructure observability' },
  { id: 'control_plane', label: 'Control plane',  icon: Shield,   description: 'Operational interventions & audit' },
] as const;

type TabId = typeof TABS[number]['id'];

interface AdminCommandCenterProps {
  activeSection?: string;
}

export function AdminCommandCenter({ activeSection }: AdminCommandCenterProps) {
  const [activeTab, setActiveTab] = useState<TabId>('telemetry');

  useEffect(() => {
    if (!activeSection) return;

    // Map section to tab
    if (['queues', 'settings'].includes(activeSection)) {
      setActiveTab('control_plane');
    } else {
      setActiveTab('telemetry');
    }

    // Scroll to section after a short delay to allow tab mounting
    const timer = setTimeout(() => {
      let elementId = '';
      if (activeSection === 'users') elementId = 'tenant-management';
      else if (activeSection === 'queues') elementId = 'queue-operations';
      else if (activeSection === 'ledger') elementId = 'financial-ledger';
      else if (activeSection === 'health') elementId = 'system-health';

      if (elementId) {
        const el = document.getElementById(elementId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [activeSection]);

  return (
    <div className="flex-1 ml-[240px] p-8 lg:p-10">

      {/* Command Center Header */}
      <header className="flex justify-between items-end border-b border-gray-200 pb-6 mb-8">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-success-500 animate-pulse" />
            <span className="text-xs font-medium text-gray-400">
              PingFlow Ops · Super Admin · Control Center
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
            Infrastructure command center
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Distributed messaging platform operations — realtime observability &amp; operational control.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-gray-500 bg-white px-3 py-2 border border-gray-200 rounded-lg shadow-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-success-500 animate-pulse" />
          <span>Live telemetry</span>
        </div>
      </header>

      {/* Tab Navigation */}
      <div className="flex gap-1 mb-8 p-1 bg-gray-100 border border-gray-200 rounded-xl w-fit">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                isActive
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? (tab.id === 'control_plane' ? 'text-danger-500' : 'text-primary-500') : ''}`} />
              {tab.label}
              {tab.id === 'control_plane' && isActive && (
                <span className="ml-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium bg-danger-50 text-danger-700">
                  Super admin
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content — mount both, hide inactive to preserve WebSocket state */}
      <div className={activeTab === 'telemetry' ? 'block' : 'hidden'}>
        <AdminDashboardClient embedded />
      </div>

      <div className={activeTab === 'control_plane' ? 'block' : 'hidden'}>
        <AdminControlPlane />
      </div>

    </div>
  );
}
