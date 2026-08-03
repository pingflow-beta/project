"use client";

import React, { useEffect, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';

export function GlobalTermsGuard({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [needsAcceptance, setNeedsAcceptance] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    async function checkStatus() {
      try {
        const res = await fetch('/api/profile/status');
        if (res.ok) {
          const data = await res.json();
          if (data.terms_accepted_at === null) {
            setNeedsAcceptance(true);
          }
        }
      } catch (err) {
        console.error('Failed to fetch terms status', err);
      } finally {
        setIsLoading(false);
      }
    }
    checkStatus();
  }, []);

  const handleAccept = async () => {
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/profile/accept-terms', { method: 'POST' });
      if (res.ok) {
        setNeedsAcceptance(false);
      } else {
        setErrorMsg('Failed to record acceptance. Please try again.');
      }
    } catch (err) {
      setErrorMsg('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
      </div>
    );
  }

  if (needsAcceptance) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-gray-900/90 backdrop-blur-sm">
        <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          
          <div className="px-6 py-5 border-b border-gray-100 flex items-center gap-3 bg-gray-50">
            <div className="w-10 h-10 bg-primary-100 rounded-full flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-primary-600" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Account Creation Agreement</h2>
              <p className="text-sm text-gray-500">You must accept our updated Terms & Conditions to proceed.</p>
            </div>
          </div>

          <div className="p-6 overflow-y-auto space-y-5 text-sm text-gray-600 flex-1">
            <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl text-blue-800">
              <strong>Action Required:</strong> By clicking "I Accept to Create Account", you acknowledge and agree to the following legally binding terms operated by <strong>Sri Trilinga Technologies Private Limited</strong>.
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-gray-900 mb-1">1. Prohibited Content</h3>
                <p>
                  You agree NOT to use the Service to send, promote, or distribute unsolicited messages (spam), adult content, pornography, sexually explicit material, hate speech, harassment, defamatory content, anti-government material, or any content that violates local, state, national, or international law.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-gray-900 mb-1">2. Zero Tolerance & No Refunds</h3>
                <p>
                  Violation of the prohibited content rules will result in immediate suspension and permanent blockage of your account. You will not receive any support or refunds for blocked accounts under any circumstances. If your WhatsApp number is banned by Meta, no refunds will be issued.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-gray-900 mb-1">3. Law Enforcement & Data Disclosure</h3>
                <p>
                  We reserve the right to disclose any user data, campaign logs, and personal information to law enforcement or courts if your use of the Service causes damages, violates the law, or if requested by legal authorities.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-gray-900 mb-1">4. Governing Law & Jurisdiction</h3>
                <p>
                  These terms are governed by the laws of India. You irrevocably submit to the exclusive jurisdiction of the courts in Hyderabad, Telangana, for any disputes arising out of or related to the use of this Service.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 border-t border-gray-100 bg-gray-50 flex flex-col gap-3">
            {errorMsg && (
              <p className="text-sm text-red-600 bg-red-50 p-2 rounded-lg border border-red-100 text-center">
                {errorMsg}
              </p>
            )}
            <button
              onClick={handleAccept}
              disabled={isSubmitting}
              className="w-full py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-medium shadow-sm transition-colors flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Recording acceptance...</span>
                </>
              ) : (
                'I Accept to Create Account'
              )}
            </button>
            <p className="text-xs text-gray-400 text-center">
              If you do not accept these terms, you must close this window and discontinue use of the Service.
            </p>
          </div>

        </div>
      </div>
    );
  }

  return <>{children}</>;
}
