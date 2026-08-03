'use client';

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, CheckCircle2, X } from 'lucide-react';

interface LegalConsentModalProps {
  isOpen: boolean;
  onAccept: () => void;
  onCancel: () => void;
}

export function LegalConsentModal({ isOpen, onAccept, onCancel }: LegalConsentModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9998]"
            onClick={onCancel}
          />
          <div className="fixed inset-0 z-[9999] overflow-y-auto">
            <div className="flex min-h-full items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden border border-gray-200"
              >
                {/* Header */}
                <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
                  <div className="flex items-center gap-2.5 text-gray-900">
                    <ShieldAlert className="w-5 h-5 text-primary-600" />
                    <h2 className="text-base font-semibold tracking-tight">Campaign Dispatch Agreement</h2>
                  </div>
                  <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-md hover:bg-gray-200">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Body content */}
                <div className="px-6 py-6 text-sm text-gray-700 space-y-4 max-h-[60vh] overflow-y-auto font-sans leading-relaxed">
                  <p className="font-medium text-gray-900">
                    By proceeding with this campaign action, you acknowledge and agree to the following terms:
                  </p>
                  
                  <ul className="space-y-4 pl-1">
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">1.</span>
                      <div>
                        <strong className="text-gray-900">Acceptable Use & Compliance:</strong> You agree to use this software strictly in compliance with applicable anti-spam laws, privacy regulations, and WhatsApp's official Terms of Service. <strong>Sri Trilinga Technologies Private Limited</strong> provides this platform solely as an infrastructure tool and does not monitor, endorse, or take responsibility for the content you dispatch.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">2.</span>
                      <div>
                        <strong className="text-gray-900">Prohibited Content:</strong> You strictly agree not to use this software to transmit, promote, or distribute any prohibited content, including but not limited to pornography, explicit sexual material, anti-government propaganda, or hate speech. Violation of this clause will result in immediate termination of your account without prior notice, forfeit of all credits and balances, and a permanent ban from our services with no right to refunds or support. Furthermore, Sri Trilinga Technologies Private Limited reserves the right to fully cooperate with law enforcement authorities and comply with court orders, which includes disclosing your data, logs, and usage history if your actions cause damage or violate applicable laws.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">3.</span>
                      <div>
                        <strong className="text-gray-900">Recipient Consent & Data Privacy:</strong> You represent and warrant that you have obtained explicit, verifiable consent from all recipients before initiating this campaign. You are solely liable for any claims arising from unsolicited communications.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">4.</span>
                      <div>
                        <strong className="text-gray-900">No Liability for Account Restrictions:</strong> You explicitly acknowledge that bulk messaging carries inherent risks. We are completely not responsible for any WhatsApp account bans, suspensions, blocking, rate-limiting, or restrictions that may occur as a result of your usage of this software. You proceed entirely at your own risk.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">5.</span>
                      <div>
                        <strong className="text-gray-900">Strict No-Refund Policy:</strong> All campaign credits consumed, subscription charges, and top-up purchases are final. We strictly do not offer refunds, chargebacks, or credit restorations under any circumstances, including but not limited to the event that your WhatsApp account is suspended, blocked, or restricted during or after a dispatch.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">6.</span>
                      <div>
                        <strong className="text-gray-900">Limitation of Liability:</strong> Under no circumstances shall Sri Trilinga Technologies Private Limited, its directors, or employees be held liable for any direct, indirect, incidental, consequential, or punitive damages arising out of your use or inability to use the software.
                      </div>
                    </li>
                    <li className="flex gap-2.5 items-start">
                      <span className="font-bold text-gray-400 select-none">7.</span>
                      <div>
                        <strong className="text-gray-900">Governing Law & Jurisdiction:</strong> This agreement and your use of the software are governed by the laws of India. Any legal disputes, claims, or controversies shall be subject exclusively to the jurisdiction of the competent courts in Hyderabad, Telangana.
                      </div>
                    </li>
                  </ul>
                  <p className="font-medium text-gray-900 pt-2 border-t border-gray-100">
                    By clicking "I Accept", you confirm that you have read, understood, and agreed to these terms.
                  </p>
                </div>

                {/* Footer / Actions */}
                <div className="px-6 py-4 bg-gray-50 border-t border-gray-200 flex justify-end gap-3">
                  <button
                    onClick={onCancel}
                    className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={onAccept}
                    className="px-5 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg flex items-center gap-2 hover:bg-primary-700 transition-colors shadow-sm cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    I Accept
                  </button>
                </div>
              </motion.div>
            </div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
