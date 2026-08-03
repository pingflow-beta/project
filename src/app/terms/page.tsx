import React from 'react';
import Link from 'next/link';

export default function TermsOfService() {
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
          <h1 className="text-3xl font-bold text-gray-900 mb-6">Terms and Conditions</h1>
          <p className="text-gray-500 mb-8">Last Updated: July 30, 2026</p>

          <div className="prose prose-blue max-w-none text-gray-600 space-y-6">
            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">1. Acceptance of Terms</h2>
              <p>
                By accessing and using PingFlow ("the Service"), operated by Sri Trilinga Technologies Private Limited, you accept and agree to be bound by the terms and provision of this agreement. 
                If you do not agree to abide by these terms, please do not use this Service.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">2. Description of Service</h2>
              <p>
                PingFlow provides a bulk messaging platform for WhatsApp. Users are responsible for obtaining explicit consent 
                from their recipients before sending messages. PingFlow is not responsible for any numbers blocked or banned by WhatsApp due to spam or violation of WhatsApp's Terms of Service.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">3. Credits, Billing, and Expiration</h2>
              <ul className="list-disc pl-5 space-y-2">
                <li><strong>Free Tier:</strong> Starter users are granted 50 free credits per calendar month. These credits expire at the end of the month and do not roll over.</li>
                <li><strong>Paid Plans:</strong> If you upgrade to a paid plan, your free tier status is immediately revoked, and any remaining free credits are forfeited. Paid plan credits are valid for the duration of the billing cycle (e.g., 30 days) and expire exactly when the cycle ends.</li>
                <li><strong>Top-ups:</strong> Credits purchased via "Top-up" do not have an expiration date.</li>
                <li><strong>Credit Consumption:</strong> The system automatically deducts credits from batches that expire the soonest.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">4. Acceptable Use Policy & Prohibited Content</h2>
              <p>
                You agree NOT to use the Service to send, promote, or distribute any of the following:
              </p>
              <ul className="list-disc pl-5 space-y-2 mt-2 font-medium text-gray-800">
                <li>Unsolicited messages (spam).</li>
                <li>Adult content, pornography, or sexually explicit material.</li>
                <li>Hate speech, harassment, or defamatory content.</li>
                <li>Anti-government material or content that incites violence.</li>
                <li>Any content that violates local, state, national, or international law.</li>
              </ul>
              <p className="mt-4 font-semibold text-gray-900">
                Violation of these rules will result in immediate suspension and permanent blockage of your account. You will not receive any support or refunds for blocked accounts.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">5. No Refunds Policy</h2>
              <p>
                All purchases, subscriptions, and top-ups are strictly non-refundable. If your account is suspended or blocked due to a violation of our Acceptable Use Policy, or if your WhatsApp number is banned by Meta, no refunds will be issued under any circumstances.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">6. Law Enforcement & Data Disclosure</h2>
              <p>
                Sri Trilinga Technologies Private Limited reserves the right to disclose any user data, campaign logs, and personal information to law enforcement or courts if your use of the Service causes damages, violates the law, or if requested by legal authorities.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">7. Disclaimer of Warranties</h2>
              <p>
                The Service is provided "as is". PingFlow makes no warranties, expressed or implied, and hereby disclaims 
                all other warranties, including without limitation, implied warranties or conditions of merchantability.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">8. Governing Law & Jurisdiction</h2>
              <p>
                These terms and conditions are governed by and construed in accordance with the laws of India. You irrevocably submit to the exclusive jurisdiction of the courts in Hyderabad, Telangana, for any disputes arising out of or related to the use of this Service.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-gray-900 mb-3">9. Contact Us</h2>
              <p>
                If you have any questions about these Terms, please contact us at support@pingflow.in or call +91 85008 02243 (9 AM to 9 PM IST).
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
