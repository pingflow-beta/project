'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { motion, useInView } from 'framer-motion';
import {
  ArrowRight,
  ChevronRight,
  Zap,
  Smartphone,
  LineChart,
  Layers,
  ShieldCheck,
  FileSpreadsheet,
  Sparkles,
  Check,
  CheckCircle2,
  Globe,
  ArrowUpRight,
} from 'lucide-react';

/* ── Animation Variants ────────────────────────────────────────── */
const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.25, 0.4, 0.25, 1] } },
};

const stagger = {
  visible: { transition: { staggerChildren: 0.1 } },
};

function AnimatedSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { once: true, margin: '-60px' });
  return (
    <motion.div
      ref={ref}
      initial="hidden"
      animate={isInView ? 'visible' : 'hidden'}
      variants={stagger}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* ── Main Page ─────────────────────────────────────────────────── */
export default function PublicLandingPage() {
  const [activeTab, setActiveTab] = useState<'editor' | 'sender' | 'stats'>('editor');
  const [liveSentCount, setLiveSentCount] = useState(18429);
  const [isSending, setIsSending] = useState(true);
  const [activeStep, setActiveStep] = useState<number>(1);
  const [emailInput, setEmailInput] = useState('');

  useEffect(() => {
    if (!isSending) return;
    const interval = setInterval(() => {
      setLiveSentCount(prev => prev + Math.floor(Math.random() * 3) + 1);
    }, 2800);
    return () => clearInterval(interval);
  }, [isSending]);

  return (
    <div className="min-h-screen bg-white text-gray-900 font-sans selection:bg-primary-100 selection:text-primary-900 overflow-x-hidden">

      {/* ── Navbar ──────────────────────────────────────────────── */}
      <nav className="fixed top-0 left-0 w-full bg-white/80 backdrop-blur-xl border-b border-gray-100 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 flex items-center justify-center overflow-hidden shrink-0">
              <img src="https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png" alt="Logo" className="w-full h-full object-contain" />
            </div>
            <span className="text-[15px] font-semibold text-gray-900">PingFlow</span>

            <div className="hidden md:flex items-center ml-10 gap-8 text-[13px] font-medium text-gray-500">
              <Link href="#features" className="hover:text-gray-900 transition-colors">Features</Link>
              <Link href="#solutions" className="hover:text-gray-900 transition-colors">Solutions</Link>
              <Link href="#workflow" className="hover:text-gray-900 transition-colors">How It Works</Link>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/sign-in" className="text-[13px] font-medium text-gray-600 hover:text-gray-900 transition-colors px-3 py-2">
              Sign In
            </Link>
            <Link href="/sign-up" className="btn btn-primary text-[13px] px-4 py-2 rounded-lg">
              Get Started Free
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Hero Section ───────────────────────────────────────── */}
      <section className="pt-36 pb-20 px-6">
        <motion.div
          initial="hidden"
          animate="visible"
          variants={stagger}
          className="max-w-4xl mx-auto flex flex-col items-center text-center"
        >
          <motion.div variants={fadeUp} className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary-50 border border-primary-100 rounded-full text-primary-700 text-xs font-medium mb-8">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Introducing Smart-Paced Outbound</span>
            <ChevronRight className="w-3 h-3" />
          </motion.div>

          <motion.h1 variants={fadeUp} className="text-4xl sm:text-5xl lg:text-7xl font-semibold tracking-tight text-gray-900 mb-6 leading-[1.08] text-balance">
            Smarter WhatsApp campaigns.{' '}
            <span className="text-primary-600">Built to protect</span> your numbers.
          </motion.h1>

          <motion.p variants={fadeUp} className="text-gray-500 text-base sm:text-lg lg:text-xl max-w-2xl mb-10 leading-relaxed">
            Connect multiple WhatsApp lines, upload customer lists, and scale outreach with intelligent warmup sequences and safety-first pacing.
          </motion.p>

          <motion.form
            variants={fadeUp}
            onSubmit={(e) => { e.preventDefault(); window.location.href = `/sign-up?email=${encodeURIComponent(emailInput)}`; }}
            className="flex flex-col sm:flex-row items-center gap-2 w-full max-w-md bg-white p-1.5 rounded-xl border border-gray-200 shadow-card"
          >
            <input
              type="email"
              placeholder="Enter your work email..."
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className="bg-transparent border-0 focus:ring-0 text-sm px-4 py-2.5 w-full text-gray-900 placeholder-gray-400 focus:outline-none"
            />
            <button
              type="submit"
              className="btn btn-primary w-full sm:w-auto px-5 py-2.5 rounded-lg text-sm whitespace-nowrap shrink-0"
            >
              Start Free
              <ArrowRight className="w-4 h-4 ml-1.5" />
            </button>
          </motion.form>

          <motion.span variants={fadeUp} className="text-xs text-gray-400 mt-4 block">
            No credit card required · Free plan includes 500 messages
          </motion.span>
        </motion.div>
      </section>

      {/* ── Interactive Product Demo ────────────────────────────── */}
      <section className="px-6 pb-28">
        <AnimatedSection className="max-w-5xl mx-auto">
          <motion.div variants={fadeUp} className="bg-white border border-gray-200 rounded-2xl shadow-elevated overflow-hidden">

            {/* Demo Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 border-b border-gray-100 gap-4">
              <div className="flex items-center gap-3">
                <div className="flex gap-1.5">
                  <div className="w-3 h-3 rounded-full bg-gray-200" />
                  <div className="w-3 h-3 rounded-full bg-gray-200" />
                  <div className="w-3 h-3 rounded-full bg-gray-200" />
                </div>
                <span className="text-xs text-gray-400 border-l border-gray-200 pl-3">
                  Campaign Controller
                </span>
              </div>

              <div className="flex bg-gray-50 p-0.5 rounded-lg border border-gray-200 text-xs font-medium">
                {(['editor', 'sender', 'stats'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={`px-3.5 py-1.5 rounded-md transition-all ${
                      activeTab === tab
                        ? 'bg-white text-gray-900 shadow-xs'
                        : 'text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    {tab === 'editor' ? 'Composer' : tab === 'sender' ? 'Multi-Sender' : 'Live Metrics'}
                  </button>
                ))}
              </div>
            </div>

            {/* Demo Content */}
            <div className="p-6 sm:p-8 min-h-[380px] grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">

              {activeTab === 'editor' && (
                <>
                  <div className="lg:col-span-7 flex flex-col justify-between gap-6">
                    <div className="space-y-4">
                      <div className="bg-gray-50 border border-gray-100 p-4 rounded-xl space-y-2">
                        <span className="text-xs font-medium text-gray-400 block">Campaign Name</span>
                        <div className="text-sm text-gray-900 font-medium">Q2 Re-Engagement Outreach</div>
                      </div>
                      <div className="bg-gray-50 border border-gray-100 p-4 rounded-xl space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-medium text-gray-400">Message Template</span>
                          <span className="badge badge-blue text-[10px]">
                            <span className="w-1.5 h-1.5 bg-primary-500 rounded-full animate-pulse" />
                            Dynamic Variables
                          </span>
                        </div>
                        <div className="text-xs font-mono text-gray-600 leading-relaxed bg-white p-3 rounded-lg border border-gray-100">
                          Hi <span className="text-primary-600 font-semibold">{'{{first_name}}'}</span>, your reservation for <span className="text-primary-600 font-semibold">{'{{event_date}}'}</span> is confirmed! 🎟️ <br />
                          Access your digital ticket: <span className="text-primary-500 underline">pingflow.co/t/{'{{ticket_id}}'}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-gray-500 bg-gray-50 px-3 py-2 rounded-lg border border-gray-100">
                      <FileSpreadsheet className="w-4 h-4 text-primary-500" />
                      <span>attendee_directory_v2.csv uploaded (12,480 leads mapped)</span>
                    </div>
                  </div>

                  <div className="lg:col-span-5 flex items-center justify-center">
                    <div className="w-full max-w-[260px] bg-gray-50 border border-gray-200 rounded-[28px] p-3 shadow-card space-y-3">
                      <div className="flex items-center justify-between border-b border-gray-100 pb-2 text-[10px] text-gray-400">
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-success-500" />
                          <span>PingFlow Sender 1</span>
                        </div>
                        <span>16:42</span>
                      </div>
                      <div className="bg-primary-50 border border-primary-100 rounded-xl p-3 text-xs text-gray-700 leading-relaxed">
                        Hi Sarah, your reservation for Friday is confirmed! 🎟️ <br />
                        Access your digital ticket: <span className="text-primary-600">pingflow.co/t/9f7b</span>
                        <div className="flex justify-end gap-0.5 mt-2">
                          <span className="text-[9px] text-gray-400">Delivered</span>
                          <Check className="w-2.5 h-2.5 text-primary-500" />
                          <Check className="w-2.5 h-2.5 text-primary-500 -ml-1.5" />
                        </div>
                      </div>
                      <button className="w-full py-2 bg-white border border-gray-200 text-gray-600 rounded-lg text-[10px] font-medium hover:bg-gray-50 transition-colors">
                        View Digital Ticket
                      </button>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'sender' && (
                <div className="lg:col-span-12 space-y-4">
                  <div className="flex justify-between items-center mb-2">
                    <div>
                      <h4 className="text-sm font-semibold text-gray-900">Active Number Rotation</h4>
                      <p className="text-xs text-gray-500 mt-1">Messages are load-balanced across pools to protect numbers and optimize deliverability.</p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {[
                      { id: 'A', phone: '+1 (555) 234-5678', pace: '15 msg/min', used: '1,840 / 3,000', status: 'Safe zone', statusColor: 'badge-green' },
                      { id: 'B', phone: '+1 (555) 345-6789', pace: '5 msg/min', used: '420 / 1,000', status: 'Warming up', statusColor: 'badge-blue' },
                    ].map((node) => (
                      <div key={node.id} className="bg-gray-50 border border-gray-100 px-5 py-4 rounded-xl flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-semibold ${node.id === 'A' ? 'bg-success-50 text-success-700' : 'bg-primary-50 text-primary-700'}`}>
                            {node.id}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-gray-900">{node.phone}</div>
                            <div className="text-xs text-gray-500">Pacing: {node.pace}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-4 text-xs">
                          <span className="text-gray-500">Daily: {node.used}</span>
                          <span className={`badge ${node.statusColor}`}>{node.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'stats' && (
                <div className="lg:col-span-12 space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      { label: 'Delivered', value: liveSentCount.toLocaleString(), sub: '99.82% success rate', subColor: 'text-success-600' },
                      { label: 'Open Rate', value: '86.41%', sub: 'Read receipts verified', subColor: 'text-gray-500' },
                      { label: 'Conversion', value: '28.94%', sub: 'Reply-based tracking', subColor: 'text-primary-600' },
                    ].map((stat) => (
                      <div key={stat.label} className="bg-gray-50 border border-gray-100 p-5 rounded-xl">
                        <span className="text-xs font-medium text-gray-400 block mb-1">{stat.label}</span>
                        <span className="text-2xl font-semibold text-gray-900 block tracking-tight">{stat.value}</span>
                        <span className={`text-xs mt-1.5 block font-medium ${stat.subColor}`}>{stat.sub}</span>
                      </div>
                    ))}
                  </div>
                  <div className="bg-gray-50 border border-gray-100 p-5 rounded-xl space-y-4">
                    <div className="flex justify-between items-center">
                      <h5 className="text-xs font-semibold text-gray-900">Campaign Delivery Progress</h5>
                      <span className="badge badge-green text-[10px]">
                        <span className="w-1.5 h-1.5 bg-success-500 rounded-full animate-pulse" />
                        Live
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-gray-500">
                        <span>Outbound queue progress</span>
                        <span>{liveSentCount > 18500 ? '99.2%' : '98.8%'}</span>
                      </div>
                      <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-primary-500 rounded-full transition-all duration-300" style={{ width: '98.8%' }} />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </AnimatedSection>
      </section>

      {/* ── Trust Metrics Bar ──────────────────────────────────── */}
      <section className="py-12 border-t border-gray-100 bg-gray-50">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 items-center text-center">
            {[
              { value: '18.4M+', label: 'Messages delivered' },
              { value: '99.98%', label: 'Session uptime' },
              { value: '< 2.4s', label: 'Avg. dispatch latency' },
              { value: '4,200+', label: 'Active businesses' },
            ].map((stat) => (
              <div key={stat.label} className="space-y-1">
                <div className="text-2xl font-semibold text-gray-900 tracking-tight">{stat.value}</div>
                <div className="text-xs text-gray-500">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Features Bento Grid ────────────────────────────────── */}
      <section id="features" className="py-28 bg-white">
        <div className="max-w-7xl mx-auto px-6">
          <AnimatedSection>
            <motion.div variants={fadeUp} className="max-w-2xl mb-20 space-y-4">
              <span className="text-xs font-semibold text-primary-600 uppercase tracking-wider">Features</span>
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight text-gray-900 leading-tight text-balance">
                Powerful sending infrastructure, beautifully simple.
              </h2>
              <p className="text-gray-500 text-base leading-relaxed">
                Enterprise-grade delivery systems designed for teams that care about campaign safety and scale.
              </p>
            </motion.div>
          </AnimatedSection>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Wide: Warmup */}
            <AnimatedSection className="lg:col-span-2">
              <motion.div variants={fadeUp} className="card p-8 h-full flex flex-col justify-between group hover:shadow-card transition-shadow">
                <div className="space-y-3 max-w-md">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center text-primary-600">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900">Intelligent Anti-Ban Warmups</h3>
                  <p className="text-gray-500 text-sm leading-relaxed">
                    Gradually increase dispatch volumes for newly linked numbers, establishing sending reputation automatically and avoiding carrier restrictions.
                  </p>
                </div>
                <div className="mt-8 bg-gray-50 rounded-xl p-4 border border-gray-100 space-y-3">
                  <div className="flex justify-between items-center text-xs text-gray-500">
                    <span>Warmup progression</span>
                    <span className="text-success-600 font-medium">92% safe-rate</span>
                  </div>
                  <div className="flex items-end gap-1 h-12 pt-2">
                    {[10, 20, 35, 50, 70, 90].map((h, i) => (
                      <div key={i} className="w-full bg-primary-500 rounded-sm transition-all" style={{ height: `${h}%`, opacity: 0.3 + (i * 0.14) }} />
                    ))}
                  </div>
                </div>
              </motion.div>
            </AnimatedSection>

            {/* Number Rotation */}
            <AnimatedSection>
              <motion.div variants={fadeUp} className="card p-8 h-full flex flex-col justify-between group hover:shadow-card transition-shadow">
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center text-primary-600">
                    <Layers className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900">Number Rotation</h3>
                  <p className="text-gray-500 text-sm leading-relaxed">
                    Link multiple sender profiles. Messages distribute across active numbers automatically, keeping throttle limits safe.
                  </p>
                </div>
                <div className="mt-8 space-y-2 text-xs">
                  {['+1 234...', '+1 345...'].map((line, i) => (
                    <div key={i} className="flex items-center justify-between p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                      <span className="text-gray-600">Line #{i + 1} ({line})</span>
                      <span className="text-success-600 font-medium">Active</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatedSection>

            {/* Audience Import */}
            <AnimatedSection>
              <motion.div variants={fadeUp} className="card p-8 h-full flex flex-col justify-between group hover:shadow-card transition-shadow">
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center text-primary-600">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900">Audience Importer</h3>
                  <p className="text-gray-500 text-sm leading-relaxed">
                    Drag and drop Excel or CSV files. Columns auto-map to dynamic template variables.
                  </p>
                </div>
                <div className="mt-8 border-2 border-dashed border-gray-200 rounded-xl p-6 text-center hover:border-primary-300 hover:bg-primary-50/30 transition-colors cursor-pointer">
                  <div className="text-xs text-gray-400 font-medium">Drop CSV or XLSX files here</div>
                </div>
              </motion.div>
            </AnimatedSection>

            {/* Wide: Analytics */}
            <AnimatedSection className="lg:col-span-2">
              <motion.div variants={fadeUp} className="card p-8 h-full flex flex-col justify-between group hover:shadow-card transition-shadow">
                <div className="space-y-3 max-w-md">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center text-primary-600">
                    <LineChart className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900">Performance Analytics</h3>
                  <p className="text-gray-500 text-sm leading-relaxed">
                    See exactly who read and interacted with your campaigns. Get actionable insights on delivery and engagement.
                  </p>
                </div>
                <div className="mt-8 grid grid-cols-3 gap-4 text-center">
                  {[
                    { label: 'Delivery Rate', value: '99.82%', color: 'text-success-600' },
                    { label: 'Read Ratio', value: '86.41%', color: 'text-gray-900' },
                    { label: 'Opt-out Rate', value: '< 0.4%', color: 'text-gray-500' },
                  ].map((m) => (
                    <div key={m.label} className="bg-gray-50 p-3.5 rounded-lg border border-gray-100">
                      <span className="text-[10px] text-gray-400 block mb-0.5">{m.label}</span>
                      <span className={`text-sm font-semibold ${m.color}`}>{m.value}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatedSection>
          </div>
        </div>
      </section>

      {/* ── Solutions ──────────────────────────────────────────── */}
      <section id="solutions" className="py-28 bg-gray-50 border-t border-gray-100">
        <div className="max-w-7xl mx-auto px-6">
          <AnimatedSection>
            <motion.div variants={fadeUp} className="max-w-xl mb-20 space-y-4">
              <span className="text-xs font-semibold text-primary-600 uppercase tracking-wider">Solutions</span>
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight text-gray-900 leading-tight">
                Designed for companies scaling outreach.
              </h2>
              <p className="text-gray-500 text-base leading-relaxed">
                PingFlow handles safe dispatch at scale, giving growth and sales teams total peace of mind.
              </p>
            </motion.div>
          </AnimatedSection>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { audience: 'Growth Agencies', benefit: 'Scale client broadcasts securely', description: 'Manage multiple client accounts from one portal with isolated credit pools and numbers.' },
              { audience: 'E-commerce Brands', benefit: 'Recover abandoned checkouts', description: 'Deploy shipping confirmations, coupon promotions, and cart recovery messages to customer chats.' },
              { audience: 'Sales Teams', benefit: 'Nurture outbound leads', description: 'Reach prospects within minutes of sign-ups. Trigger personalized drip campaigns to book calls.' },
            ].map((item) => (
              <AnimatedSection key={item.audience}>
                <motion.div variants={fadeUp} className="card p-6 h-full flex flex-col justify-between space-y-4 hover:shadow-card transition-shadow">
                  <div className="space-y-3">
                    <span className="text-xs font-semibold text-primary-600">{item.audience}</span>
                    <h4 className="text-base font-semibold text-gray-900 leading-snug">{item.benefit}</h4>
                    <p className="text-sm text-gray-500 leading-relaxed">{item.description}</p>
                  </div>
                  <div className="flex items-center gap-1 text-sm font-medium text-primary-600 group cursor-pointer">
                    Learn more <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                </motion.div>
              </AnimatedSection>
            ))}
          </div>
        </div>
      </section>

      {/* ── How It Works ───────────────────────────────────────── */}
      <section id="workflow" className="py-28 bg-white border-t border-gray-100">
        <div className="max-w-7xl mx-auto px-6">
          <AnimatedSection>
            <motion.div variants={fadeUp} className="max-w-xl mb-20 space-y-4">
              <span className="text-xs font-semibold text-primary-600 uppercase tracking-wider">How It Works</span>
              <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight text-gray-900 leading-tight">
                Send your first campaign in minutes.
              </h2>
            </motion.div>
          </AnimatedSection>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5 space-y-3">
              {[
                { n: 1, title: 'Connect Your WhatsApp', desc: 'Scan a QR code from the dashboard to link one or multiple sending lines.' },
                { n: 2, title: 'Import Your Contacts', desc: 'Upload contacts via CSV or Excel. Variables are auto-mapped from column headers.' },
                { n: 3, title: 'Launch Your Campaign', desc: 'Set pacing rules, enable warmup protection, and start sending with one click.' },
              ].map((step) => (
                <button
                  key={step.n}
                  onClick={() => setActiveStep(step.n)}
                  className={`w-full text-left p-5 rounded-xl border transition-all flex gap-4 items-start ${
                    activeStep === step.n
                      ? 'bg-primary-50 border-primary-200 shadow-soft'
                      : 'bg-white border-transparent hover:bg-gray-50'
                  }`}
                >
                  <div className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center shrink-0 transition-all ${
                    activeStep === step.n
                      ? 'bg-primary-600 text-white'
                      : 'bg-gray-100 text-gray-500'
                  }`}>
                    {step.n}
                  </div>
                  <div className="space-y-1">
                    <h4 className={`text-sm font-semibold transition-colors ${activeStep === step.n ? 'text-gray-900' : 'text-gray-600'}`}>{step.title}</h4>
                    <p className="text-sm text-gray-500 leading-relaxed">{step.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            <AnimatedSection className="lg:col-span-7">
              <motion.div variants={fadeUp} className="card p-8 min-h-[300px] flex items-center justify-center relative overflow-hidden">

                {activeStep === 1 && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4 text-center max-w-xs">
                    <div className="w-36 h-36 bg-gray-50 p-2 rounded-xl mx-auto flex items-center justify-center shadow-soft border border-gray-100">
                      <div className="w-full h-full bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTAwIiB2aWV3Qm94PSIwIDAgMTAwIDEwMCI+PGcgZmlsbD0iIzIyMjIyMiI+PHJlY3QgeD0iMTAiIHk9IjEwIiB3aWR0aD0iMjAiIGhlaWdodD0iMjAiLz48cmVjdCB4PSI3MCIgeT0iMTAiIHdpZHRoPSIyMCIgaGVpZ2h0PSIyMCIvPjxyZWN0IHg9IjEwIiB5PSI3MCIgd2lkdGg9IjIwIiBoc2l6ZT0iMjAiIGhlaWdodD0iMjAiLz48cmVjdCB4PSIzMCIgeT0iMzAiIHdpZHRoPSI0MCIgaGVpZ2h0PSI0MCIvPjwvZz48L3N2Zz4=')] bg-cover opacity-60" />
                    </div>
                    <p className="text-sm text-gray-500">Scan with WhatsApp → Link Devices</p>
                  </motion.div>
                )}

                {activeStep === 2 && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3 w-full max-w-sm text-xs">
                    <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 flex justify-between">
                      <span className="text-gray-500">File:</span>
                      <span className="text-gray-700 font-medium">vip_customers.csv</span>
                    </div>
                    <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 space-y-2">
                      <div className="text-gray-400 font-medium text-[10px] uppercase tracking-wider">Variable Mapping</div>
                      <div className="flex justify-between border-b border-gray-100 py-1.5 text-gray-600">
                        <span>Column &quot;Phone&quot;</span>
                        <span className="text-success-600 font-medium">→ Recipient · 99% match</span>
                      </div>
                      <div className="flex justify-between py-1.5 text-gray-600">
                        <span>Column &quot;Name&quot;</span>
                        <span className="text-success-600 font-medium">→ {'{{first_name}}'}</span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeStep === 3 && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center space-y-4 max-w-xs">
                    <div className="w-14 h-14 bg-success-50 border border-success-100 rounded-full flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-7 h-7 text-success-600" />
                    </div>
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-gray-900">Campaign dispatched</div>
                      <p className="text-sm text-gray-500">12,480 contacts queued with warmup protection</p>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            </AnimatedSection>
          </div>
        </div>
      </section>

      {/* ── CTA Section ────────────────────────────────────────── */}
      <section className="py-28 px-6 bg-gray-50 border-t border-gray-100">
        <AnimatedSection className="max-w-3xl mx-auto text-center space-y-8">
          <motion.h2 variants={fadeUp} className="text-3xl sm:text-5xl font-semibold tracking-tight text-gray-900 leading-tight">
            Ready to scale your outbound?
          </motion.h2>
          <motion.p variants={fadeUp} className="text-gray-500 text-base sm:text-lg max-w-xl mx-auto leading-relaxed">
            Create an account in 30 seconds. Connect your WhatsApp and send your first campaign for free.
          </motion.p>
          <motion.div variants={fadeUp} className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link href="/sign-up" className="btn btn-primary w-full sm:w-auto px-8 py-3 text-base">
              Get Started Free
            </Link>
            <Link href="/sign-in" className="btn btn-secondary w-full sm:w-auto px-8 py-3 text-base">
              Sign In to Dashboard
            </Link>
          </motion.div>
          <motion.span variants={fadeUp} className="text-xs text-gray-400 block">
            Free plan includes 500 messages · No credit card required
          </motion.span>
        </AnimatedSection>
      </section>

      {/* ── Footer ─────────────────────────────────────────────── */}
      <footer className="border-t border-gray-200 bg-white py-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row justify-between items-start gap-12">
          <div className="space-y-4 max-w-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 bg-primary-50 rounded-lg flex items-center justify-center">
                <Zap className="text-primary-600 w-4 h-4" />
              </div>
              <span className="text-[15px] font-semibold text-gray-900">PingFlow</span>
            </div>
            <p className="text-sm text-gray-500 leading-relaxed">
              WhatsApp campaign platform for businesses that need reliable, safe bulk messaging at scale.
            </p>
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <Globe className="w-3.5 h-3.5" />
              <span>Available worldwide</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-10 text-sm w-full md:w-auto">
            {[
              { title: 'Product', links: [['Warmup Engine', '#features'], ['Number Rotation', '#features'], ['Analytics', '#features'], ['Pricing', '/pricing']] },
              { title: 'Resources', links: [['Documentation', '/docs'], ['System Status', '/status'], ['Sending Guidelines', '/guides']] },
              { title: 'Company', links: [['Terms of Service', '/terms'], ['Privacy Policy', '/privacy'], ['Security', '/security']] },
            ].map((col) => (
              <div key={col.title} className="flex flex-col gap-3">
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">{col.title}</span>
                {col.links.map(([label, href]) => (
                  <Link key={label} href={href} className="text-gray-500 hover:text-gray-900 transition-colors">{label}</Link>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-6 pt-10 mt-10 border-t border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-gray-400">
          <span>&copy; {new Date().getFullYear()} PingFlow. All rights reserved.</span>
          <span>Built for premium business growth</span>
        </div>
      </footer>
    </div>
  );
}
