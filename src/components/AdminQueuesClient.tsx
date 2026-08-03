'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  TerminalSquare,
  Play,
  Pause,
  Trash2,
  Activity,
  Database,
  Cpu,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Clock,
  Zap,
  ServerCrash
} from 'lucide-react';
import { useAuth } from '@clerk/nextjs';
import { io, Socket } from 'socket.io-client';

interface QueueCount {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
}

export function AdminQueuesClient() {
  const { getToken, isLoaded, userId } = useAuth();
  const [queueHealth, setQueueHealth] = useState<{
    campaignQueue: QueueCount;
    messageQueue: QueueCount;
    statusFlags: { queueBackpressure: boolean; drainModeActive: boolean };
  } | null>({
    campaignQueue: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, paused: 0 },
    messageQueue: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, paused: 0 },
    statusFlags: { queueBackpressure: false, drainModeActive: false }
  });

  const [workerHealth, setWorkerHealth] = useState<{
    redisStatus: string;
    activeWorkers: { campaignWorkers: number; messageWorkers: number };
    statusFlags: { workerStalled: boolean };
  } | null>({
    redisStatus: 'connected',
    activeWorkers: { campaignWorkers: 0, messageWorkers: 0 },
    statusFlags: { workerStalled: false }
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState<string | null>(null);

  // Dialog modal states
  const [confirmAction, setConfirmAction] = useState<'drain' | 'resume' | 'flush' | null>(null);
  const [reason, setReason] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchQueueData = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      if (!token) return;

      const [queueRes, workerRes] = await Promise.all([
        fetch('/api-backend/admin/queues/health', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api-backend/admin/workers/health', { headers: { Authorization: `Bearer ${token}` } })
      ]);

      const queueContentType = queueRes.headers.get("content-type");
      const workerContentType = workerRes.headers.get("content-type");

      if (queueContentType?.includes("application/json") && workerContentType?.includes("application/json")) {
        const queueData = await queueRes.json();
        const workerData = await workerRes.json();

        if (queueData.success) {
          setQueueHealth(queueData);
        }
        if (workerData.success) {
          setWorkerHealth(workerData);
        }
      } else {
        console.error('Non-JSON response received from queue or worker health endpoints.');
      }
    } catch (err) {
      console.error('🛑 Failed to retrieve queue and worker fleet telemetry:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getToken, userId]);

  useEffect(() => {
    if (isLoaded && userId) {
      fetchQueueData();
    } else if (isLoaded && !userId) {
      setIsLoading(false);
    }
  }, [isLoaded, userId, fetchQueueData]);

  // Socket listener for realtime state feedback
  useEffect(() => {
    let socket: Socket;
    const initSocket = async () => {
      const token = await getToken();
      if (!token) return;
      socket = io(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001', { auth: { token } });
      socket.emit('subscribe_admin_telemetry');
      socket.on('admin_action_feedback', () => {
        fetchQueueData();
      });
    };
    initSocket();
    return () => { socket?.disconnect(); };
  }, [getToken, fetchQueueData]);

  const handleQueueAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmAction) return;

    setIsSubmitting(confirmAction);
    let endpoint = '';
    let method = 'POST';
    let bodyObj = {};

    if (confirmAction === 'drain') {
      endpoint = '/api-backend/admin/queues/drain';
      bodyObj = { reason: reason || 'Enforce Global Maintenance Drain' };
    } else if (confirmAction === 'resume') {
      endpoint = '/api-backend/admin/queues/drain/disable';
      bodyObj = { reason: reason || 'Resume normal operations' };
    } else if (confirmAction === 'flush') {
      endpoint = '/api-backend/admin/queues/flush';
      bodyObj = { reason: reason || 'Triaging queue backlog logs' };
    }

    try {
      const token = await getToken();
      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(bodyObj)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        await fetchQueueData();
        setConfirmAction(null);
        setReason('');
        setSuccessMsg(
          confirmAction === 'drain' ? 'Queue processing suspended globally.' :
          confirmAction === 'resume' ? 'Queue processing resumed.' :
          'Queue logs flushed successfully.'
        );
        setTimeout(() => setSuccessMsg(''), 4500);
      } else {
        alert(`Failed to perform queue action: ${data.error || 'System error'}`);
      }
    } catch (err) {
      console.error('🛑 Queue operation failed:', err);
      alert('Network failure executing operation.');
    } finally {
      setIsSubmitting(null);
    }
  };

  const getMetricPercentage = (part: number, total: number) => {
    if (!total) return 0;
    return Math.round((part / total) * 100);
  };

  const drainActive = queueHealth?.statusFlags.drainModeActive || false;
  const backpressureActive = queueHealth?.statusFlags.queueBackpressure || false;
  const stalledWorkers = workerHealth?.statusFlags.workerStalled || false;

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">

      {/* Header */}
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Queues</h1>
          <p className="text-sm text-gray-500 mt-1">
            Monitor queue health, worker status, and manage global operations.
          </p>
        </div>
        <button
          onClick={() => { setIsLoading(true); fetchQueueData(); }}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm font-medium transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Success Message */}
      {successMsg && (
        <div className="p-4 rounded-xl bg-success-50 border border-success-200 text-success-700 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-success-500 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Emergency Warning Banners */}
      <div className="space-y-3">
        {drainActive && (
          <div className="p-4 rounded-xl bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-danger-500 shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold block mb-0.5">Drain mode active</strong>
              All processing queues are paused. Workers will finish active tasks but won't consume new messages.
            </div>
          </div>
        )}

        {backpressureActive && (
          <div className="p-4 rounded-xl bg-warning-50 border border-warning-200 text-warning-700 text-sm flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-warning-500 shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold block mb-0.5">High backpressure detected</strong>
              Processing buffers have exceeded healthy thresholds. Check session health or consider scaling workers.
            </div>
          </div>
        )}

        {stalledWorkers && !drainActive && (
          <div className="p-4 rounded-xl bg-danger-50 border border-danger-200 text-danger-700 text-sm flex items-start gap-3">
            <ServerCrash className="w-5 h-5 text-danger-500 shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold block mb-0.5">Workers stalled</strong>
              No active worker threads detected. The queue consumer may be unresponsive.
            </div>
          </div>
        )}
      </div>

      {/* Fleet Overview KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block">Redis connection</span>
            <span className={`text-sm font-semibold ${workerHealth?.redisStatus === 'connected' ? 'text-success-600' : 'text-danger-600'}`}>
              {workerHealth?.redisStatus ? workerHealth.redisStatus.charAt(0).toUpperCase() + workerHealth.redisStatus.slice(1) : 'Checking...'}
            </span>
          </div>
          <Database className={`w-8 h-8 ${workerHealth?.redisStatus === 'connected' ? 'text-success-200' : 'text-danger-200'}`} />
        </div>

        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block">Campaign workers</span>
            <span className="text-2xl font-semibold tracking-tight text-gray-900 block">
              {workerHealth?.activeWorkers.campaignWorkers ?? 0} <span className="text-sm font-normal text-gray-400">active</span>
            </span>
          </div>
          <Cpu className="w-8 h-8 text-primary-200" />
        </div>

        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-medium text-gray-500 uppercase tracking-wider block">Message workers</span>
            <span className="text-2xl font-semibold tracking-tight text-gray-900 block">
              {workerHealth?.activeWorkers.messageWorkers ?? 0} <span className="text-sm font-normal text-gray-400">active</span>
            </span>
          </div>
          <Cpu className="w-8 h-8 text-violet-200" />
        </div>
      </div>

      {/* Command Panel */}
      <section className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Queue controls</h3>
          <p className="text-xs text-gray-500 mt-1">Manage global queue state for maintenance or incident response.</p>
        </div>

        <div className="flex flex-wrap gap-3">
          {drainActive ? (
            <button
              onClick={() => setConfirmAction('resume')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-sm font-medium transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>Resume queues</span>
            </button>
          ) : (
            <button
              onClick={() => setConfirmAction('drain')}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition-colors"
            >
              <Pause className="w-4 h-4" />
              <span>Suspend queues</span>
            </button>
          )}

          <button
            onClick={() => setConfirmAction('flush')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg text-sm font-medium transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>Flush logs</span>
          </button>
        </div>
      </section>

      {/* Queue Job Counters Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Campaign dispatch queue card */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TerminalSquare className="w-4 h-4 text-primary-500" />
              <h3 className="text-sm font-semibold text-gray-900">Campaign queue</h3>
            </div>
            <span className="text-xs text-gray-400 font-mono">Cluster 1</span>
          </div>

          <div className="p-5 space-y-4">
            {isLoading ? (
              <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 text-gray-300 animate-spin" /></div>
            ) : !queueHealth ? (
              <div className="text-center py-6 text-gray-400 text-sm">No data available</div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-center text-sm">
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Active</span>
                    <span className="text-lg font-semibold text-gray-900">{queueHealth.campaignQueue.active}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Waiting</span>
                    <span className="text-lg font-semibold text-gray-900">{queueHealth.campaignQueue.waiting}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Delayed</span>
                    <span className="text-lg font-semibold text-warning-600">{queueHealth.campaignQueue.delayed}</span>
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center text-gray-500">
                    <span>Completion rate</span>
                    <span className="font-mono text-gray-700">
                      {queueHealth.campaignQueue.completed} / {queueHealth.campaignQueue.completed + queueHealth.campaignQueue.failed || 1}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary-500 rounded-full"
                      style={{ width: `${getMetricPercentage(queueHealth.campaignQueue.completed, queueHealth.campaignQueue.completed + queueHealth.campaignQueue.failed)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Message Routing queue card */}
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TerminalSquare className="w-4 h-4 text-violet-500" />
              <h3 className="text-sm font-semibold text-gray-900">Message queue</h3>
            </div>
            <span className="text-xs text-gray-400 font-mono">Cluster 2</span>
          </div>

          <div className="p-5 space-y-4">
            {isLoading ? (
              <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 text-gray-300 animate-spin" /></div>
            ) : !queueHealth ? (
              <div className="text-center py-6 text-gray-400 text-sm">No data available</div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-center text-sm">
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Active</span>
                    <span className="text-lg font-semibold text-gray-900">{queueHealth.messageQueue.active}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Waiting</span>
                    <span className="text-lg font-semibold text-gray-900">{queueHealth.messageQueue.waiting}</span>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
                    <span className="text-xs text-gray-500 block mb-1">Delayed</span>
                    <span className="text-lg font-semibold text-warning-600">{queueHealth.messageQueue.delayed}</span>
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center text-gray-500">
                    <span>Completion rate</span>
                    <span className="font-mono text-gray-700">
                      {queueHealth.messageQueue.completed} / {queueHealth.messageQueue.completed + queueHealth.messageQueue.failed || 1}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-violet-500 rounded-full"
                      style={{ width: `${getMetricPercentage(queueHealth.messageQueue.completed, queueHealth.messageQueue.completed + queueHealth.messageQueue.failed)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Confirmation Dialog Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl overflow-hidden">

            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
              <h2 className="text-base font-semibold text-gray-900">
                {confirmAction === 'drain' && 'Suspend queue processing'}
                {confirmAction === 'resume' && 'Resume queue processing'}
                {confirmAction === 'flush' && 'Flush queue logs'}
              </h2>
              <button
                onClick={() => { setConfirmAction(null); setReason(''); }}
                className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Warning Message block */}
            <div className={`mx-6 mt-5 p-3 rounded-lg text-sm flex items-start gap-2.5 ${
              confirmAction === 'resume'
                ? 'bg-success-50 border border-success-200 text-success-700'
                : 'bg-danger-50 border border-danger-200 text-danger-700'
            }`}>
              <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${confirmAction === 'resume' ? 'text-success-500' : 'text-danger-500'}`} />
              <span>
                {confirmAction === 'drain' && 'This pauses all processing pipelines globally. Active jobs will complete, but no new dispatches will execute.'}
                {confirmAction === 'resume' && 'This resumes queue consumers globally. Pending dispatches will start processing immediately.'}
                {confirmAction === 'flush' && 'This flushes completed and failed job logs. Active queues are unaffected, but historical data will be cleared.'}
              </span>
            </div>

            {/* Form */}
            <form onSubmit={handleQueueAction} className="p-6 space-y-4">

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Reason</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why this action is needed..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-white border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors resize-none"
                  required
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => { setConfirmAction(null); setReason(''); }}
                  className="flex-1 py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 rounded-lg transition-colors text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting !== null}
                  className={`flex-1 py-2.5 text-white rounded-lg flex items-center justify-center gap-1.5 text-sm font-medium disabled:opacity-50 transition-colors ${
                    confirmAction === 'resume'
                      ? 'bg-primary-600 hover:bg-primary-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      {confirmAction === 'resume' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                      <span>
                        {confirmAction === 'drain' && 'Confirm suspend'}
                        {confirmAction === 'resume' && 'Confirm resume'}
                        {confirmAction === 'flush' && 'Confirm flush'}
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
