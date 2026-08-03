'use client';

import React from 'react';
import { useUser } from '@clerk/nextjs';
import { Settings, User, Bell, Shield, Smartphone, Cpu, Activity, Terminal } from 'lucide-react';

export default function SettingsPage() {
  const { user, isLoaded } = useUser();

  if (!isLoaded) {
    return (
      <div className="p-8 h-screen flex flex-col items-center justify-center bg-gray-50 text-gray-600">
        <Settings className="w-8 h-8 text-primary-600 animate-spin mb-3" />
        <span className="text-sm text-gray-500">Loading settings…</span>
      </div>
    );
  }

  if (!user) return null;

  return (
    <main className="p-8 max-w-4xl mx-auto text-gray-600 font-sans select-none">

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 mb-12 border-b border-gray-200 pb-8">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-primary-600 animate-pulse"></span>
            <span className="text-xs font-medium text-gray-500">Settings</span>
          </div>
          <h2 className="text-3xl font-semibold tracking-tight text-gray-900 mb-2">Account Settings</h2>
          <p className="text-gray-500 text-sm">Manage your profile, preferences, and message retry settings.</p>
        </div>
      </div>

      <div className="space-y-8">

        {/* Profile Section */}
        <section className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-gray-200 flex items-center gap-3">
            <User className="w-5 h-5 text-primary-600" />
            <h3 className="font-semibold text-gray-900 text-sm">Personal information</h3>
          </div>
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div>
                <label className="block text-sm font-medium text-gray-600 mb-2">Full name</label>
                <div className="p-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-900">
                  {user.fullName || 'Not provided'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-600 mb-2">Email address</label>
                <div className="p-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-900">
                  {user.primaryEmailAddress?.emailAddress}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Messaging Preferences */}
        <section className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-gray-200 flex items-center gap-3">
            <Smartphone className="w-5 h-5 text-primary-600" />
            <h3 className="font-semibold text-gray-900 text-sm">Messaging defaults</h3>
          </div>
          <div className="p-6 space-y-6 text-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="font-medium text-gray-900 text-sm mb-1">Delay between messages</h4>
                <p className="text-sm text-gray-500 leading-relaxed">Add a random stagger interval between dispatches to prevent target span filters.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200">2 Minutes</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-gray-100">
              <div>
                <h4 className="font-medium text-gray-900 text-sm mb-1">Auto-retry failed messages</h4>
                <p className="text-sm text-gray-500 leading-relaxed">Automatically re-queue failed dispatches back to message queue worker arrays.</p>
              </div>
              <div className="w-10 h-5 bg-primary-600 rounded-full relative cursor-pointer shadow-sm">
                <div className="absolute right-0.5 top-0.5 w-3.5 h-3.5 bg-white rounded-full shadow-sm"></div>
              </div>
            </div>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="bg-danger-50 rounded-xl border border-danger-200 overflow-hidden">
          <div className="p-6 border-b border-danger-200 flex items-center gap-3">
            <Shield className="w-5 h-5 text-danger-600" />
            <h3 className="font-semibold text-danger-700 text-sm">Danger zone</h3>
          </div>
          <div className="p-6 text-sm">
            <p className="text-gray-600 leading-relaxed mb-6">Decommissioning this profile will permanently clean up all historical campaigns, credit balances, and active node uplinks from the database. This action is terminal and cannot be reverted.</p>
            <button className="bg-danger-600 hover:bg-danger-700 text-white px-5 py-2.5 rounded-lg font-medium text-sm cursor-pointer transition-colors">
              Delete account
            </button>
          </div>
        </section>
      </div>

      {/* Footer */}
      <div className="mt-12 border-t border-gray-200 pt-6 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-gray-400">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5"><Cpu className="w-3.5 h-3.5" /> Managed by Clerk</span>
          <span className="flex items-center gap-1.5"><Terminal className="w-3.5 h-3.5" /> Encrypted storage</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-green-500 animate-pulse" />
          <span className="text-gray-500">Synced</span>
        </div>
      </div>
    </main>
  );
}
