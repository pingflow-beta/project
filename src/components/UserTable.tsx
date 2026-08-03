'use client';

import React, { useState, useEffect } from 'react';
import { CreditCard, Search, ArrowUpRight, X, Loader2, Sparkles, CheckCircle2 } from 'lucide-react';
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

export function UserTable() {
  const { getToken, isLoaded, userId } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Credit Modal States
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [creditAmount, setCreditAmount] = useState('100');
  const [adjustmentDesc, setAdjustmentDesc] = useState('Admin adjustment');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);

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
        console.error('Expected JSON from admin users endpoint.');
      }
    } catch (err) {
      console.error('🛑 Failed to fetch real users:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;

    setIsSubmitting(true);
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/admin/users/${selectedUser.id}/credits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: parseInt(creditAmount),
          description: adjustmentDesc,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        // Refetch users list
        await fetchUsers();

        // Show dynamic feedback
        setIsModalOpen(false);
        setShowSuccessToast(true);
        setTimeout(() => setShowSuccessToast(false), 3000);
      } else {
        alert(`Failed to adjust credits: ${data.error || 'Unknown error'}`);
      }
    } catch (err) {
      console.error('💥 Credit adjustment error:', err);
      alert('Network error adjusting credits.');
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

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">

      {/* Header with Search */}
      <div className="p-5 border-b border-gray-200 bg-white flex flex-col sm:flex-row justify-between items-center gap-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary-600" />
            Users
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">{users.length} total users</p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
          />
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-x-auto">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />
            <span className="text-sm text-gray-500">Loading users…</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="py-20 text-center text-gray-500 text-sm">
            No users found
          </div>
        ) : (
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50 text-gray-500 text-xs font-medium uppercase tracking-wider border-b border-gray-100">
                <th className="px-6 py-3.5 font-medium">Name</th>
                <th className="px-6 py-3.5 font-medium">Clerk ID</th>
                <th className="px-6 py-3.5 font-medium text-right">Credits</th>
                <th className="px-6 py-3.5 font-medium text-center">Role</th>
                <th className="px-6 py-3.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-gray-50 transition-colors group">

                  {/* Name */}
                  <td className="px-6 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-primary-50 border border-primary-100 text-primary-600 flex items-center justify-center font-semibold text-xs">
                        {user.full_name?.charAt(0) || 'U'}
                      </div>
                      <div>
                        <div className="font-medium text-gray-900 text-sm">{user.full_name || 'N/A'}</div>
                        <div className="text-gray-500 text-xs">{user.email || 'N/A'}</div>
                      </div>
                    </div>
                  </td>

                  {/* Clerk ID */}
                  <td className="px-6 py-3.5 text-xs font-mono text-gray-400 select-all">
                    {user.clerk_id}
                  </td>

                  {/* Credits Balance */}
                  <td className="px-6 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <span className={`text-sm font-medium font-mono ${
                        user.credits > 100 ? 'text-success-700' : user.credits > 0 ? 'text-warning-700' : 'text-danger-700'
                      }`}>
                        {user.credits.toLocaleString()}
                      </span>
                      <span className="text-xs text-gray-400">credits</span>
                    </div>
                  </td>

                  {/* Role */}
                  <td className="px-6 py-3.5 text-center">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      user.role === 'admin'
                        ? 'bg-danger-50 text-danger-700'
                        : 'bg-primary-50 text-primary-700'
                    }`}>
                      {user.role}
                    </span>
                  </td>

                  {/* Actions */}
                  <td className="px-6 py-3.5 text-right">
                    <button
                      onClick={() => {
                        setSelectedUser(user);
                        setIsModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-gray-300 hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700 text-gray-600 rounded-lg text-xs font-medium transition-all"
                      title="Adjust Balance"
                    >
                      <CreditCard className="w-3 h-3" />
                      <span>Top up</span>
                    </button>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Credit Top-Up Modal */}
      {isModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden animate-in fade-in zoom-in duration-200">

            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-200 bg-white flex justify-between items-center">
              <div>
                <h3 className="text-xs font-medium text-gray-500">Adjust balance</h3>
                <h2 className="text-sm font-semibold text-gray-900 mt-1">Adjust credits: {selectedUser.full_name}</h2>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleTopupSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm text-gray-600 mb-1.5">Amount (positive to add, negative to deduct)</label>
                <input
                  type="number"
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg text-sm bg-white px-3.5 py-2.5 text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                  required
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1.5">Description</label>
                <input
                  type="text"
                  value={adjustmentDesc}
                  onChange={(e) => setAdjustmentDesc(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg text-sm bg-white px-3.5 py-2.5 text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                  required
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 bg-white border border-gray-300 text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg text-sm font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving…</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Save changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Success Toast */}
      {showSuccessToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 bg-white border border-gray-200 rounded-xl shadow-xl animate-in slide-in-from-bottom-5 duration-200">
          <CheckCircle2 className="w-4 h-4 text-success-600" />
          <span className="text-sm text-gray-900">Credits updated successfully</span>
        </div>
      )}

    </div>
  );
}
