'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  FileUp, Play, CheckCircle2, AlertCircle, Loader2, Smartphone, Globe, Terminal, XSquare, Activity, ShieldAlert
} from 'lucide-react';
import { io } from 'socket.io-client';
import * as XLSX from 'xlsx';
import { useAuth } from '@clerk/nextjs';
import { LegalConsentModal } from './LegalConsentModal';

interface BulkSenderProps {
  profileId: string;
}

interface WASession {
  sessionId: string;
  phone: string | null;
  status: string;
}

interface ExcelContact {
  number: string;
  name?: string | null;
}

export function BulkSender({ profileId }: BulkSenderProps) {
  const { getToken } = useAuth();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedTemplateMediaUrl, setSelectedTemplateMediaUrl] = useState<string | null>(null);
  const [numbersInput, setNumbersInput] = useState('');
  const [excelContacts, setExcelContacts] = useState<ExcelContact[]>([]);
  const [isExcelMode, setIsExcelMode] = useState(false);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);

  useEffect(() => {
    if (profileId && profileId !== 'default_tenant') {
      getToken().then(token => {
        if (!token) return;
        fetch('/api-backend/templates/list?profileId=' + profileId, {
          headers: { Authorization: `Bearer ${token}` }
        })
          .then(res => {
            const contentType = res.headers.get("content-type");
            if (contentType && contentType.indexOf("application/json") !== -1) {
              return res.json();
            } else {
              throw new Error("Received non-JSON response from server.");
            }
          })
          .then(data => setTemplates(data.templates || []))
          .catch(err => console.error('Failed to fetch templates:', err));
      });
    }
  }, [profileId, getToken]);

  const [numbersList, setNumbersList] = useState<string[]>([]);
  const [sessions, setSessions] = useState<WASession[]>([]);
  const [selectedSession, setSelectedSession] = useState<string>('');

  const [isSending, setIsSending] = useState(false);
  const [campaignId, setCampaignIdState] = useState<string | null>(null);
  const campaignIdRef = useRef<string | null>(null);

  const setCampaignId = (id: string | null) => {
    campaignIdRef.current = id;
    setCampaignIdState(id);
  };

  const [progress, setProgress] = useState({ sent: 0, failed: 0, total: 0 });
  const [status, setStatus] = useState<'idle' | 'running' | 'completed' | 'error' | 'cancelled'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const [defaultCountryCode, setDefaultCountryCode] = useState('91');

  const normalizeNumber = (raw: string) => {
    let cleaned = raw.replace(/\D/g, '');
    if (cleaned.startsWith('0') && cleaned.length === 11) cleaned = cleaned.substring(1);
    if (cleaned.length === 10) cleaned = defaultCountryCode + cleaned;
    if (cleaned.startsWith(defaultCountryCode + '0') && cleaned.length === 13) cleaned = defaultCountryCode + cleaned.substring(3);
    return cleaned;
  };

  useEffect(() => {
    if (isExcelMode) return;
    if (!numbersInput) {
      setNumbersList([]);
      return;
    }
    const parsed = numbersInput
      .split(/[\n, ]+/)
      .map(n => normalizeNumber(n))
      .filter(n => n.length >= 11);
    setNumbersList([...new Set(parsed)]);
  }, [numbersInput, isExcelMode, defaultCountryCode]);

  useEffect(() => {
    let activeSocket: any = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const initSocket = async (attempt = 1) => {
      const MAX_ATTEMPTS = 5;
      const RETRY_DELAY_MS = 1000;

      try {
        const token = await getToken();

        if (!token) {
          // Clerk hasn't hydrated yet — silently retry instead of erroring
          if (attempt < MAX_ATTEMPTS) {
            retryTimer = setTimeout(() => initSocket(attempt + 1), RETRY_DELAY_MS);
          }
          // No console.error — this is expected during initial render
          return;
        }

        const socket = io('http://localhost:3001', {
          auth: { token }
        });
        activeSocket = socket;

        socket.emit('check_sessions', { profileId });

        socket.on('sessions_list', ({ sessions }) => {
          setSessions(sessions);
          if (sessions.length > 0 && !selectedSession) setSelectedSession(sessions[0].sessionId);
        });

        socket.on('campaign_progress', (data) => {
          const currentId = campaignIdRef.current;
          if (!currentId || data.campaignId === currentId) {
            setProgress({ sent: data.sent, failed: data.failed, total: data.total });
          }
        });

        socket.on('campaign_completed', (data) => {
          const currentId = campaignIdRef.current;
          if (!currentId || data.campaignId === currentId) {
            setIsSending(false);
            setStatus('completed');
          }
        });

        socket.on('campaign_cancelled', (data) => {
          const currentId = campaignIdRef.current;
          if (!currentId || data.campaignId === currentId) {
            setIsSending(false);
            setStatus('cancelled');
          }
        });

        // Auto-reconnect: refresh token and reconnect if socket drops
        socket.on('disconnect', (reason) => {
          if (reason === 'io server disconnect' || reason === 'transport close') {
            // Server kicked the socket (e.g. expired JWT) — retry with fresh token
            setTimeout(() => initSocket(1), 2000);
          }
        });

      } catch (err) {
        console.error('🛑 Socket connection failed in BulkSender:', err);
      }
    };

    initSocket();

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      if (activeSocket) activeSocket.disconnect();
    };
  }, [profileId, selectedSession]);

  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);

      const parsed: ExcelContact[] = data.map((row: any) => {
        const numKey = Object.keys(row).find(k => k.toLowerCase().includes('number') || k.toLowerCase().includes('phone') || k.toLowerCase().includes('contact'));
        const nameKey = Object.keys(row).find(k => k.toLowerCase().includes('name') || k.toLowerCase().includes('contact name'));

        const rawNumber = numKey ? String(row[numKey]) : '';
        const number = normalizeNumber(rawNumber);

        const rawName = nameKey && row[nameKey] ? String(row[nameKey]).trim() : '';
        const name = rawName && rawName.toLowerCase() !== 'undefined' ? rawName : null;

        return { number, name };
      }).filter(c => c.number.length >= 11);

      setExcelContacts(parsed);
      setIsExcelMode(true);
    };
    reader.readAsBinaryString(file);
  };

  const handleLaunchClick = () => {
    const finalContacts = isExcelMode
      ? excelContacts.map(c => ({ number: c.number, name: c.name }))
      : numbersList.map(n => ({ number: n, name: null }));

    if (!name || !message || finalContacts.length === 0 || !selectedSession) {
      setErrorMsg('Please provide a campaign name, message, contacts, and select a session.');
      return;
    }

    setIsLegalModalOpen(true);
  };

  const handleLaunch = async () => {
    setIsLegalModalOpen(false);
    
    const finalContacts = isExcelMode
      ? excelContacts.map(c => ({ number: c.number, name: c.name }))
      : numbersList.map(n => ({ number: n, name: null }));

    setIsSending(true);
    setStatus('running');
    setErrorMsg('');
    setCampaignId(null);
    setProgress({ sent: 0, failed: 0, total: finalContacts.length });

    const formData = new FormData();
    formData.append('profileId', profileId);
    formData.append('sessionId', selectedSession);
    formData.append('name', name || `Campaign ${new Date().toLocaleTimeString()}`);
    formData.append('contacts', JSON.stringify(finalContacts));
    formData.append('message', message);
    if (selectedFile) {
      formData.append('file', selectedFile);
    } else if (selectedTemplateMediaUrl) {
      formData.append('mediaUrl', selectedTemplateMediaUrl);
    }

    try {
      const token = await getToken();
      const res = await fetch('/api-backend/campaign/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`API_REJECTED: ${text || 'Failed to enqueue campaign workflow.'}`);
      }

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (data && data.dbCampaignId) {
          setCampaignId(data.dbCampaignId);
        }
        if (data && data.warning === 'PARTIAL_SUCCESS_DUE_TO_CREDITS') {
          // Fallback UI error message if pushToast isn't directly available here
          setErrorMsg(data.message || 'Warning: Partial submission due to credit limits.');
        }
      } else {
        throw new Error('Server enqueued campaign, but returned non-JSON confirmation.');
      }
    } catch (err: any) {
      setErrorMsg(err.message);
      setIsSending(false);
      setStatus('error');
    }
  };

  const handleCancel = async () => {
    if (!campaignId) return;
    try {
      const token = await getToken();
      await fetch(`/api-backend/campaign/${campaignId}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ profileId })
      });
      setStatus('cancelled');
      setIsSending(false);
    } catch (err) {
      console.error('Failed to cancel workflow', err);
    }
  };

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-xs w-full max-w-5xl overflow-hidden font-sans text-gray-900">

      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <Terminal className="w-5 h-5 text-primary-600" />
          <h2 className="text-sm font-semibold tracking-tight text-gray-900">Campaign sender</h2>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
          Connected
        </div>
      </div>

      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">

        {/* Left Column: Configuration */}
        <div className="lg:col-span-7 space-y-5">

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700">Session</label>
            <div className="relative">
              <select
                value={selectedSession}
                onChange={(e) => setSelectedSession(e.target.value)}
                className="w-full border border-gray-300 rounded-lg bg-white pl-10 pr-3.5 py-2.5 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 appearance-none cursor-pointer"
                disabled={isSending}
              >
                {sessions.length === 0 && <option value="">No sessions available</option>}
                {sessions.map(s => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.phone ? `+${s.phone}` : 'Active session'} · {s.sessionId.split('_').pop()}
                  </option>
                ))}
              </select>
              <Smartphone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700">Campaign name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Q4 promo batch 1"
              className="w-full border border-gray-300 rounded-lg bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              disabled={isSending}
            />
          </div>

          {/* Contact Ingestion */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
            <div className="flex border-b border-gray-200">
              <button
                onClick={() => setIsExcelMode(false)}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors ${!isExcelMode ? 'bg-white text-gray-900 border-b-2 border-primary-600' : 'text-gray-500 hover:text-gray-700 bg-gray-50'}`}
              >
                Manual input
              </button>
              <button
                onClick={() => setIsExcelMode(true)}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors ${isExcelMode ? 'bg-white text-gray-900 border-b-2 border-primary-600' : 'text-gray-500 hover:text-gray-700 bg-gray-50'}`}
              >
                Upload file
              </button>
            </div>

            <div className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <Globe className="w-3.5 h-3.5 text-gray-400" />
                <select
                  value={defaultCountryCode}
                  onChange={(e) => setDefaultCountryCode(e.target.value)}
                  className="bg-transparent text-sm text-gray-600 focus:outline-none cursor-pointer"
                >
                  <option value="91">+91 (India)</option>
                  <option value="1">+1 (US)</option>
                  <option value="44">+44 (UK)</option>
                </select>
              </div>

              {!isExcelMode ? (
                <div>
                  <textarea
                    rows={4}
                    value={numbersInput}
                    onChange={(e) => setNumbersInput(e.target.value)}
                    placeholder="Enter phone numbers, one per line…"
                    className="w-full border border-gray-300 rounded-lg bg-white px-3.5 py-2.5 text-sm font-mono text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
                    disabled={isSending}
                  />
                  <div className="mt-2 text-xs text-gray-500 flex justify-between">
                    <span>{numbersList.length > 0 ? 'Ready to send' : 'Waiting for input'}</span>
                    <span>Valid contacts: <span className="font-medium text-gray-900">{numbersList.length}</span></span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 hover:bg-gray-100 hover:border-primary-300 transition-colors p-8 text-center relative group">
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleExcelUpload}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <FileUp className="w-6 h-6 text-gray-400 mx-auto mb-3 group-hover:text-primary-500 transition-colors" />
                    <p className="text-sm text-gray-600">Drop your file here, or click to browse</p>
                    <p className="text-xs text-gray-400 mt-1">.xlsx, .xls, or .csv</p>
                  </div>
                  {excelContacts.length > 0 && (
                    <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 p-3 rounded-lg border border-green-200">
                      <CheckCircle2 className="w-4 h-4 text-green-600" />
                      {excelContacts.length} contacts loaded
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Template Selection dropdown */}
          {templates.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Template</label>
              <div className="relative">
                <select
                  onChange={(e) => {
                    const tId = e.target.value;
                    const selected = templates.find(t => t.id === tId);
                    if (selected) {
                      setMessage(selected.content || '');
                      if (selected.media_url) {
                        setSelectedTemplateMediaUrl(selected.media_url);
                      } else {
                        setSelectedTemplateMediaUrl(null);
                      }
                    } else {
                      setSelectedTemplateMediaUrl(null);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg bg-white pl-10 pr-3.5 py-2.5 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 appearance-none cursor-pointer"
                  disabled={isSending}
                >
                  <option value="">Select a template…</option>
                  {templates.map(t => (
                    <option key={t.id} value={t.id}>{t.title}{t.media_url ? ' · has media' : ''}</option>
                  ))}
                </select>
                <FileUp className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700">Message</label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your message… Use {name} for personalization"
              className="w-full border border-gray-300 rounded-lg bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none"
              disabled={isSending}
            />
          </div>

          {/* Media Attachment */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700">Media attachment <span className="text-gray-400 font-normal">(optional)</span></label>
            <div className="border-2 border-dashed border-gray-300 hover:border-primary-300 rounded-xl p-4 bg-gray-50 hover:bg-gray-100 transition-colors relative">
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.gif,.pdf,.mp4,.mp3"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setSelectedFile(file);
                  if (file) {
                    // Override template media since user uploaded a custom file
                    setSelectedTemplateMediaUrl(null);
                  }
                }}
                className="absolute inset-0 opacity-0 cursor-pointer"
                disabled={isSending}
              />
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-primary-50 border border-primary-200 rounded-lg flex items-center justify-center text-primary-500 shrink-0">
                  <FileUp className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {selectedFile ? selectedFile.name : selectedTemplateMediaUrl ? 'Template media attached' : 'PDF, PNG, JPG, MP4, or MP3'}
                  </p>
                  <p className="text-xs text-gray-500">
                    {selectedFile ? `${Math.round(selectedFile.size / 1024)} KB` : selectedTemplateMediaUrl ? 'Using preloaded media' : 'Drag & drop or click to select'}
                  </p>
                </div>
                {(selectedFile || selectedTemplateMediaUrl) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setSelectedFile(null);
                      setSelectedTemplateMediaUrl(null);
                    }}
                    className="bg-red-600 text-white hover:bg-red-700 rounded-lg text-xs font-medium px-3 py-1.5 cursor-pointer relative z-10 transition-colors"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Execution & Telemetry */}
        <div className="lg:col-span-5 flex flex-col gap-5">

          {/* Pre-flight Check */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5">
            <h4 className="text-sm font-semibold text-gray-900 mb-4 border-b border-gray-100 pb-3">Summary</h4>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Total contacts</span>
                <span className="font-medium text-gray-900">{isExcelMode ? excelContacts.length : numbersList.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Credits required</span>
                <span className="font-medium text-gray-900">{isExcelMode ? excelContacts.length : numbersList.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Delivery mode</span>
                <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-primary-700">Durable queue</span>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-red-700">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              <p className="text-sm">{errorMsg}</p>
            </div>
          )}

          {/* Action Buttons */}
          {status === 'idle' || status === 'error' ? (
            <button
              onClick={handleLaunchClick}
              disabled={isSending || (isExcelMode ? excelContacts.length === 0 : numbersList.length === 0) || !selectedSession}
              className={`w-full text-sm font-medium py-2.5 rounded-lg transition-all flex items-center justify-center gap-2 ${
                isSending || (isExcelMode ? excelContacts.length === 0 : numbersList.length === 0) || !selectedSession
                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed border border-gray-200'
                  : 'bg-primary-600 hover:bg-primary-700 text-white shadow-xs'
              }`}
            >
              <Play className="w-4 h-4 fill-current" />
              Start campaign
            </button>
          ) : (
            <div className="space-y-4">

              {/* Active Telemetry Panel */}
              <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-1 h-full bg-primary-500"></div>

                <div className="flex justify-between items-center mb-4">
                  <span className="text-sm font-medium text-gray-900">
                    {status === 'running' ? 'Sending…' : status === 'completed' ? 'Campaign complete' : 'Partially executed because it was manually stopped by the user.'}
                  </span>
                  <span className="text-sm font-mono font-medium text-primary-600">
                    {progress.total > 0 ? Math.round(((progress.sent + progress.failed) / progress.total) * 100) : 0}%
                  </span>
                </div>

                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden mb-5">
                  <div
                    className={`h-full rounded-full transition-all ${status === 'cancelled' ? 'bg-amber-500' : 'bg-primary-500'}`}
                    style={{ width: `${progress.total > 0 ? Math.round(((progress.sent + progress.failed) / progress.total) * 100) : 0}%` }}
                  ></div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 flex flex-col gap-1 text-center">
                    <p className="text-xs text-gray-500">Sent</p>
                    <p className="text-lg font-semibold font-mono text-green-600">{progress.sent}</p>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 flex flex-col gap-1 text-center">
                    <p className="text-xs text-gray-500">Failed</p>
                    <p className="text-lg font-semibold font-mono text-red-600">{progress.failed}</p>
                  </div>
                </div>
              </div>

              {/* Cancel Button */}
              {status === 'running' && (
                <button
                  onClick={handleCancel}
                  className="w-full text-sm font-medium py-2.5 rounded-lg flex items-center justify-center gap-2 bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  <XSquare className="w-4 h-4" />
                  Cancel campaign
                </button>
              )}

              {/* Background notice */}
              {status === 'running' && (
                <div className="text-xs text-gray-500 text-center border border-gray-200 p-2.5 rounded-lg bg-gray-50 flex items-center gap-2 justify-center">
                  <Activity className="w-3.5 h-3.5 text-primary-500 animate-pulse" />
                  Running in background — safe to close this tab
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      
      <LegalConsentModal 
        isOpen={isLegalModalOpen} 
        onAccept={handleLaunch} 
        onCancel={() => setIsLegalModalOpen(false)} 
      />
    </div>
  );
}
