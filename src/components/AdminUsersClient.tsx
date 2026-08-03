'use client';

import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  CreditCard,
  ShieldAlert,
  Sliders,
  Loader2,
  X,
  CheckCircle,
  ArrowUpRight,
  UserCheck,
  TrendingUp,
  AlertCircle
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';

interface Profile {
  id: string;
  clerk_id: string;
  full_name: string;
  email: string;
  credits: number;
  role: 'user' | 'admin';
  created_at: string;
}

export function AdminUsersClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [modalType, setModalType] = useState<'credits' | 'suspend' | 'rate-cap' | null>(null);

  // Form fields
  const [creditAmount, setCreditAmount] = useState('100');
  const [rateCapAmount, setRateCapAmount] = useState('50');
  const [actionReason, setActionReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (isLoaded && userId) {
      fetchUsers();
    } else if (isLoaded && !userId) {
      setIsLoading(false);
    }
  }, [isLoaded, userId]);

  const fetchUsers = async () => {
    if (!userId) return;
    setIsLoading(true);
    try {
      const token = await getToken();
      if (!token) return;

      const res = await fetch('/api-backend/admin/users', {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data.success && data.users) {
          setUsers(data.users);
        }
      } else {
        const text = await res.text();
        console.error('Expected JSON from /admin/users, got:', text.substring(0, 100));
      }
    } catch (err) {
      console.error('🛑 Failed to retrieve user profiles:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !modalType) return;

    setIsSubmitting(true);
    let url = '';
    let bodyObj = {};

    if (modalType === 'credits') {
      url = `/api-backend/admin/users/${selectedUser.id}/credits`;
      bodyObj = {
        amount: parseInt(creditAmount),
        description: actionReason || 'Admin balance adjustment'
      };
    } else if (modalType === 'suspend') {
      url = `/api-backend/admin/accounts/${selectedUser.id}/suspend`;
      bodyObj = {
        reason: actionReason || 'Abuse mitigation containment'
      };
    } else if (modalType === 'rate-cap') {
      url = `/api-backend/admin/accounts/${selectedUser.id}/rate-cap`;
      bodyObj = {
        reason: actionReason || 'Hourly dispatch cap override',
        capPerHour: parseInt(rateCapAmount)
      };
    }

    try {
      const token = await getToken();
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(bodyObj)
      });
      const resData = await res.json();

      if (res.ok && resData.success) {
        await fetchUsers();
        setModalType(null);
        setSelectedUser(null);
        setActionReason('');
        setSuccessMessage(
          modalType === 'credits' ? 'Credits successfully updated.' :
          modalType === 'suspend' ? 'Account suspended and all active campaigns canceled.' :
          'Custom rate limits applied to this account.'
        );
        setTimeout(() => setSuccessMessage(''), 4000);
      } else {
        alert(`Action failed: ${resData.error || 'Unknown error'}`);
      }
    } catch (err) {
      console.error('🛑 Administrative action failed:', err);
      alert('Network failure executing operation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase();
    return (
      (u.full_name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.clerk_id || '').toLowerCase().includes(q)
    );
  });

  // Business metrics
  const totalAccounts = users.length;
  const adminAccounts = users.filter(u => u.role === 'admin').length;
  const standardAccounts = totalAccounts - adminAccounts;

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">

      {/* Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Users</h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage user accounts, adjust credit balances, set rate limits, and suspend accounts.
          </p>
        </div>
      </header>

      {/* Success Notification */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-success-50 border border-success-200 text-success-700 text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-success-500 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Total users</span>
          <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{totalAccounts}</span>
          <span className="text-xs text-gray-400 mt-1 block">All registered accounts</span>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Standard users</span>
          <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{standardAccounts}</span>
          <span className="text-xs text-gray-400 mt-1 block">Non-admin accounts</span>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
          <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block mb-2">Administrators</span>
          <span className="text-2xl font-semibold tracking-tight text-gray-900 block">{adminAccounts}</span>
          <span className="text-xs text-gray-400 mt-1 block">Admin-level accounts</span>
        </div>
      </div>

      {/* User Directory */}
      <section className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">

        {/* Actions bar */}
        <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">User directory</h3>
            <p className="text-xs text-gray-500 mt-0.5">Search by name, email, or account ID.</p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search users..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
            />
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <Loader2 className="w-6 h-6 text-primary-500 animate-spin" />
              <span className="text-sm text-gray-400">Loading users...</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-20 text-center text-sm text-gray-400">
              No matching users found.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Account ID</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Credits</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Role</th>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-gray-50/50 transition-colors">

                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-primary-50 text-primary-600 flex items-center justify-center font-semibold text-xs uppercase">
                          {user.full_name?.charAt(0) || 'U'}
                        </div>
                        <div>
                          <div className="font-medium text-gray-900">{user.full_name || 'Unnamed user'}</div>
                          <div className="text-xs text-gray-500 mt-0.5">{user.email || 'No email'}</div>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4 text-gray-400 font-mono text-xs select-all">
                      {user.id}
                    </td>

                    <td className="px-6 py-4">
                      <span className={`font-mono font-semibold text-sm ${
                        user.credits > 100 ? 'text-success-600' : user.credits > 0 ? 'text-warning-600' : 'text-danger-600'
                      }`}>
                        {user.credits.toLocaleString()}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        user.role === 'admin'
                          ? 'bg-danger-50 text-danger-700'
                          : 'bg-gray-100 text-gray-700'
                      }`}>
                        {user.role === 'admin' ? 'Admin' : 'User'}
                      </span>
                    </td>

                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => {
                            setSelectedUser(user);
                            setModalType('credits');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition-colors"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Credits</span>
                        </button>

                        <button
                          onClick={() => {
                            setSelectedUser(user);
                            setModalType('rate-cap');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium transition-colors"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Rate limit</span>
                        </button>

                        {user.role !== 'admin' && (
                          <button
                            onClick={() => {
                              setSelectedUser(user);
                              setModalType('suspend');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition-colors"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Suspend</span>
                          </button>
                        )}
                      </div>
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Action Modal */}
      {modalType && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl overflow-hidden">

            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
              <div>
                <h2 className="text-base font-semibold text-gray-900">
                  {modalType === 'credits' && 'Adjust credits'}
                  {modalType === 'suspend' && 'Suspend account'}
                  {modalType === 'rate-cap' && 'Set rate limit'}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">{selectedUser.full_name || selectedUser.email}</p>
              </div>
              <button
                onClick={() => { setModalType(null); setSelectedUser(null); }}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Warning for Suspension */}
            {modalType === 'suspend' && (
              <div className="mx-6 mt-5 p-3 bg-danger-50 border border-danger-200 rounded-lg text-sm text-danger-700 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-danger-500 mt-0.5" />
                <span>
                  Suspending this account will immediately cancel all running campaigns and revoke access for <strong>{selectedUser.full_name}</strong>.
                </span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleActionSubmit} className="p-6 space-y-4">

              {/* Credit Amount field */}
              {modalType === 'credits' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Credit amount</label>
                  <input
                    type="number"
                    value={creditAmount}
                    onChange={(e) => setCreditAmount(e.target.value)}
                    placeholder="Positive to add, negative to deduct"
                    className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors font-mono"
                    required
                  />
                  <p className="text-xs text-gray-400 mt-1.5">Current balance: {selectedUser.credits} credits</p>
                </div>
              )}

              {/* Rate Cap Amount field */}
              {modalType === 'rate-cap' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Hourly message limit</label>
                  <input
                    type="number"
                    value={rateCapAmount}
                    onChange={(e) => setRateCapAmount(e.target.value)}
                    placeholder="e.g. 50 messages per hour"
                    className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors font-mono"
                    required
                  />
                  <p className="text-xs text-gray-400 mt-1.5">Default: 50 messages/hour</p>
                </div>
              )}

              {/* Reason */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Reason</label>
                <textarea
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Explain the reason for this action..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors resize-none"
                  required
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => { setModalType(null); setSelectedUser(null); }}
                  className="flex-1 py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex-1 py-2.5 text-white rounded-lg flex items-center justify-center gap-1.5 text-sm font-medium disabled:opacity-50 transition-colors ${
                    modalType === 'suspend'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-primary-600 hover:bg-primary-700'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpRight className="w-4 h-4" />
                      <span>
                        {modalType === 'credits' && 'Update credits'}
                        {modalType === 'suspend' && 'Confirm suspension'}
                        {modalType === 'rate-cap' && 'Apply limit'}
                      </span>
                    </>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}
