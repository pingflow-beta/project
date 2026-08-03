import React from 'react';
import { Phone, Mail, Clock, HeadphonesIcon } from 'lucide-react';

export default function SupportPage() {
  return (
    <div className="min-h-screen bg-gray-50 py-12 px-6 lg:px-12">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-gray-900 flex items-center gap-2.5">
            <HeadphonesIcon className="w-8 h-8 text-primary-600" />
            Support Center
          </h1>
          <p className="text-sm text-gray-500 mt-2">
            We are here to help! Get in touch with our support team for any queries or assistance.
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-8 shadow-sm">
          <h2 className="text-xl font-semibold text-gray-900 mb-6">Contact Us</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="flex items-start gap-4 p-5 bg-gray-50 rounded-xl border border-gray-100">
              <div className="w-10 h-10 bg-primary-50 rounded-lg flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5 text-primary-600" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900">Phone Support</h3>
                <p className="text-lg font-mono font-bold text-gray-900 mt-1">+91 85008 02243</p>
                <div className="flex items-center gap-1.5 mt-2 text-xs text-gray-500 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  <span>9:00 AM to 9:00 PM (IST)</span>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5 bg-gray-50 rounded-xl border border-gray-100">
              <div className="w-10 h-10 bg-primary-50 rounded-lg flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5 text-primary-600" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900">Email Support</h3>
                <p className="text-base font-medium text-gray-900 mt-1.5">
                  <a href="mailto:support@pingflow.in" className="hover:text-primary-600 hover:underline transition-colors">
                    support@pingflow.in
                  </a>
                </p>
                <p className="text-xs text-gray-500 mt-2 font-medium">
                  We usually respond within 24 hours.
                </p>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
