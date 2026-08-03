import React from 'react';
import Link from 'next/link';

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 bg-primary-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-xl leading-none">P</span>
            </div>
            <span className="font-semibold text-xl tracking-tight text-gray-900">PingFlow</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 py-12 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-2xl p-8 md:p-12 shadow-sm border border-gray-200">
          <h1 className="text-3xl font-bold text-gray-900 mb-6">Privacy Policy</h1>
          <p className="text-gray-500 mb-8">Last Updated: July 30, 2026</p>

          <div className="prose prose-blue max-w-none text-gray-600 space-y-6">
            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. Information We Collect</h2>
              <p>
                We collect information you provide directly to us when you create an account, such as your name, email address, and payment information. We also collect the contact lists (phone numbers and names) that you upload solely for the purpose of executing your messaging campaigns. This Service is operated by Sri Trilinga Technologies Private Limited.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. How We Use Your Information</h2>
              <p>
                We use the information we collect to:
              </p>
              <ul className="list-disc pl-5 space-y-2 mt-2">
                <li>Provide, maintain, and improve our services.</li>
                <li>Process your transactions and send you related information.</li>
                <li>Send technical notices, updates, and support messages.</li>
                <li>Execute your requested messaging campaigns.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Data Security and Privacy</h2>
              <p>
                We take data security seriously. Your contact lists are stored securely and are never shared with, sold to, or rented to third parties for marketing purposes. Once a campaign is processed, we retain logs solely for your dashboard analytics and error tracking.
              </p>
              <p className="mt-2 font-semibold">
                Exceptions: Sri Trilinga Technologies Private Limited reserves the right to disclose your personal information, campaign logs, and contact lists to law enforcement agencies or courts in Hyderabad, Telangana, if you use the Service for prohibited content (adult content, hate speech, anti-government) or if your actions cause damage or violate local, state, or international laws.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Third-Party Services</h2>
              <p>
                We use third-party services such as Clerk for authentication and Razorpay for payment processing. These services have their own privacy policies governing how they handle your data. We also interact with the WhatsApp network to deliver your messages.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. Data Retention</h2>
              <p>
                We retain your account data and campaign history as long as your account is active. If you wish to delete your account and all associated data, you may do so by contacting support.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">6. Contact Us</h2>
              <p>
                If you have any questions or concerns about this Privacy Policy or our data practices, please contact us at privacy@pingflow.in.
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
