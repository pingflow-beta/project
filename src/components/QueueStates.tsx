import React from 'react';
import {
  Clock,
  RefreshCw,
  AlertOctagon,
  Activity,
  CheckCircle2,
  Inbox
} from 'lucide-react';

export type JobStatus =
  | 'queued'
  | 'active'
  | 'delayed'
  | 'retrying'
  | 'abandoned'
  | 'completed';

interface QueueStatusBadgeProps {
  status: JobStatus;
  detail?: string;
  className?: string;
}

export function QueueStatusBadge({ status, detail, className = '' }: QueueStatusBadgeProps) {
  const config = {
    queued: {
      color: 'text-gray-600',
      bg: 'bg-gray-50',
      icon: Inbox,
      label: 'Queued'
    },
    active: {
      color: 'text-primary-700',
      bg: 'bg-primary-50',
      icon: Activity,
      label: 'Processing'
    },
    delayed: {
      color: 'text-warning-700',
      bg: 'bg-warning-50',
      icon: Clock,
      label: 'Rate limited'
    },
    retrying: {
      color: 'text-warning-700',
      bg: 'bg-warning-50',
      icon: RefreshCw,
      label: 'Retrying'
    },
    abandoned: {
      color: 'text-danger-700',
      bg: 'bg-danger-50',
      icon: AlertOctagon,
      label: 'Failed'
    },
    completed: {
      color: 'text-success-700',
      bg: 'bg-success-50',
      icon: CheckCircle2,
      label: 'Completed'
    }
  };

  const current = config[status];
  const Icon = current.icon;

  return (
    <div className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${current.bg} ${className}`}>
      <Icon className={`w-3 h-3 ${current.color} ${status === 'active' || status === 'retrying' ? 'animate-pulse' : ''}`} />
      <span className={current.color}>
        {current.label}
        {detail && <span className="ml-1 opacity-70">({detail})</span>}
      </span>
    </div>
  );
}

interface QueueJobCardProps {
  jobId: string;
  campaignId: string;
  status: JobStatus;
  targetNumber: string;
  attempt: number;
  maxAttempts?: number;
  nextRetryAt?: Date;
  errorLog?: string;
}

export function QueueJobCard({
  jobId,
  campaignId,
  status,
  targetNumber,
  attempt,
  maxAttempts = 5,
  nextRetryAt,
  errorLog
}: QueueJobCardProps) {

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-4 flex flex-col gap-3 hover:border-gray-300 transition-colors relative overflow-hidden group">

      {/* Status Bar Indicator */}
      <div className={`absolute top-0 left-0 w-1 h-full transition-colors ${
        status === 'active' ? 'bg-primary-500' :
        status === 'delayed' ? 'bg-warning-500' :
        status === 'retrying' ? 'bg-warning-500' :
        status === 'abandoned' ? 'bg-danger-500' :
        status === 'completed' ? 'bg-success-500' : 'bg-gray-200'
      }`}></div>

      <div className="flex justify-between items-start pl-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-mono text-gray-900">{targetNumber}</span>
            <QueueStatusBadge status={status} />
          </div>
          <span className="text-xs text-gray-500">
            Job {jobId.substring(0, 8)} · Campaign {campaignId.split('_').pop()}
          </span>
        </div>

        {/* Attempt Counter */}
        <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 px-2 py-1 rounded-lg" title="Attempt Count">
          <RefreshCw className={`w-3 h-3 ${attempt > 1 ? 'text-warning-600' : 'text-gray-400'}`} />
          <span className="text-xs text-gray-500">
            {attempt}/{maxAttempts}
          </span>
        </div>
      </div>

      {/* State-specific context area */}
      {(status === 'delayed' || status === 'retrying' || status === 'abandoned') && (
        <div className="pl-2 mt-1">
          <div className={`text-xs p-2.5 rounded-lg border ${
            status === 'abandoned' ? 'bg-danger-50 border-danger-100 text-danger-700' :
            'bg-warning-50 border-warning-100 text-warning-700'
          }`}>
            <div className="flex flex-col gap-1">
              <span className="font-medium">
                {status === 'abandoned' ? 'Delivery failed' : 'Retry scheduled'}
              </span>
              <span className="truncate opacity-90">{errorLog || 'Connection timed out during handshake.'}</span>
              {nextRetryAt && status !== 'abandoned' && (
                <span className="mt-1 text-gray-500">
                  Resuming at {nextRetryAt.toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
