'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { useSignUp, useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { MessageCircle, Shield, Zap, Users, BarChart3, Eye, EyeOff, Loader2, ArrowLeft, Check } from 'lucide-react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';

// ── Google icon SVG ──
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 0 0 1 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

/** Extract a user-friendly message from a Clerk v7 error */
function getClerkErrorMessage(error: any, fallback: string): string {
  if (!error) return fallback;
  // ClerkError has .longMessage and .message directly (no .errors array)
  return error.longMessage || error.message || fallback;
}

type AuthStep = 'form' | 'verify';

export default function SignUpPage() {
  // Clerk v7 signal-based API — cast to any to avoid TS issues with signal types
  const { signUp } = useSignUp() as any;
  const { isSignedIn } = useAuth();
  const router = useRouter();

  const [step, setStep] = useState<AuthStep>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState('');

  // Redirect if already signed in
  useEffect(() => {
    if (isSignedIn) {
      router.push('/dashboard');
    }
  }, [isSignedIn, router]);

  // Password strength
  const passwordChecks = {
    length: password.length >= 8,
    number: /\d/.test(password),
    mixed: /[a-z]/.test(password) && /[A-Z]/.test(password),
  };
  const passwordStrength = Object.values(passwordChecks).filter(Boolean).length;

  const handleSignUp = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signUp) {
      setError('Authentication service is not ready. Please refresh the page.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      // Clerk v7: use signUp.password() for email+password sign-up
      const result = await signUp.password({
        emailAddress: email,
        password,
        firstName: firstName.trim() || undefined,
        lastName: lastName.trim() || undefined,
      });

      if (result.error) {
        setError(getClerkErrorMessage(result.error, 'Something went wrong.'));
        setLoading(false);
        return;
      }

      // If email verification is needed, send the code
      if (signUp.status === 'missing_requirements') {
        await signUp.verifications.sendEmailCode();
        setStep('verify');
      } else if (signUp.status === 'complete') {
        await signUp.finalize();
        router.push('/dashboard');
      }
    } catch (err: any) {
      console.error('[SignUp] Error:', err);
      setError(getClerkErrorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [email, password, firstName, lastName, signUp, router]);

  const handleVerify = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signUp) return;
    setError('');
    setLoading(true);

    try {
      const result = await signUp.verifications.verifyEmailCode({ code });

      if (result.error) {
        setError(getClerkErrorMessage(result.error, 'Invalid code.'));
        setLoading(false);
        return;
      }

      if (signUp.status === 'complete') {
        await signUp.finalize();
        router.push('/dashboard');
      }
    } catch (err: any) {
      console.error('[SignUp] Verify error:', err);
      setError(getClerkErrorMessage(err, 'Invalid code. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [code, signUp, router]);

  const handleGoogleOAuth = useCallback(async () => {
    if (!signUp) return;
    setOauthLoading(true);
    try {
      // Clerk v7: use signUp.sso() — absolute URLs so Clerk redirects back to OUR app
      const origin = window.location.origin;
      await signUp.sso({
        strategy: 'oauth_google',
        redirectUrl: `${origin}/sso-callback`,
        redirectCallbackUrl: `${origin}/dashboard`,
      });
    } catch (err: any) {
      console.error('[SignUp] OAuth error:', err);
      setOauthLoading(false);
      setError('Could not connect to Google. Please try again.');
    }
  }, [signUp]);

  const features = [
    { icon: Zap, text: 'Bulk send up to 100K messages/day' },
    { icon: Shield, text: 'Built-in anti-ban & smart warmup' },
    { icon: Users, text: 'Multi-number session management' },
    { icon: BarChart3, text: 'Real-time delivery analytics' },
  ];

  const fadeSlide = {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -8 },
    transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  };

  if (isSignedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafafa]">
        <Loader2 className="w-6 h-6 animate-spin text-primary-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#fafafa] text-gray-900 font-sans">

      {/* ── Left Panel ── */}
      <div className="hidden lg:flex lg:w-[50%] bg-[#0a0a0a] p-12 xl:p-16 flex-col justify-between relative overflow-hidden">
        <div className="absolute top-0 left-1/2 w-[600px] h-[600px] bg-primary-500/15 rounded-full blur-[140px] -translate-y-1/3 -translate-x-1/2" />
        <div className="absolute bottom-0 right-0 w-[300px] h-[300px] bg-emerald-400/10 rounded-full blur-[80px] translate-y-1/4" />

        <Link href="/" className="flex items-center gap-2.5 relative z-10 hover:opacity-80 transition-opacity">
          <div className="w-8 h-8 bg-primary-500 rounded-lg flex items-center justify-center">
            <MessageCircle className="text-white w-4 h-4" strokeWidth={2.5} />
          </div>
          <span className="text-[15px] font-semibold text-white tracking-tight">PingFlow</span>
        </Link>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.25, 0.4, 0.25, 1] as [number, number, number, number] }}
          className="my-auto space-y-10 relative z-10 max-w-md"
        >
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 bg-primary-500/15 text-primary-400 text-[12px] font-semibold px-3 py-1.5 rounded-lg">
              <Zap className="w-3 h-3" />
              Free to start · No credit card
            </div>
            <h1 className="text-[40px] xl:text-[44px] font-bold text-white leading-[1.1] tracking-tight">
              Scale WhatsApp<br />outreach safely.
            </h1>
            <p className="text-gray-400 text-[16px] leading-relaxed max-w-sm">
              Join 2,400+ businesses sending millions of messages with enterprise-grade delivery and protection.
            </p>
          </div>

          <div className="space-y-3.5">
            {features.map(({ icon: Icon, text }, i) => (
              <motion.div
                key={text}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.4, delay: 0.3 + i * 0.08 }}
                className="flex items-center gap-3"
              >
                <div className="w-7 h-7 rounded-lg bg-primary-500/15 flex items-center justify-center shrink-0">
                  <Icon className="w-3.5 h-3.5 text-primary-400" />
                </div>
                <span className="text-[14px] text-gray-300">{text}</span>
              </motion.div>
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.5 }}
            className="flex items-center gap-3 pt-2"
          >
            <div className="flex -space-x-2">
              {['AK', 'RS', 'MP', 'DL'].map((initials, i) => (
                <div key={i} className="w-8 h-8 rounded-full bg-gradient-to-br from-gray-700 to-gray-600 border-2 border-[#0a0a0a] flex items-center justify-center text-[10px] text-gray-400 font-semibold">
                  {initials}
                </div>
              ))}
            </div>
            <div className="text-[13px] text-gray-500">
              <span className="text-gray-300 font-medium">2,400+</span> teams already onboard
            </div>
          </motion.div>
        </motion.div>

        <div className="flex items-center gap-6 relative z-10">
          {[
            { icon: Shield, text: 'GDPR ready' },
            { icon: Check, text: 'SOC 2' },
            { icon: Zap, text: '99.9% SLA' },
          ].map(({ icon: Icon, text }) => (
            <div key={text} className="flex items-center gap-1.5 text-[12px] text-gray-500">
              <Icon className="w-3.5 h-3.5 text-gray-600" />
              <span>{text}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Right Panel — Custom Auth Card ── */}
      <div className="w-full lg:w-[50%] flex flex-col justify-center items-center px-5 py-10 sm:px-8 lg:px-12 xl:px-20 relative">

        <div className="lg:hidden flex items-center gap-2.5 mb-10 self-start">
          <div className="w-8 h-8 bg-primary-500 rounded-lg flex items-center justify-center">
            <MessageCircle className="text-white w-4 h-4" strokeWidth={2.5} />
          </div>
          <span className="text-[15px] font-semibold text-gray-900 tracking-tight">PingFlow</span>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] }}
          className="w-full max-w-[440px]"
        >
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.02)] p-8 sm:p-10">

            <AnimatePresence mode="wait">
              {/* ═══ Step 1: Registration Form ═══ */}
              {step === 'form' && (
                <motion.div key="form" {...fadeSlide}>
                  <div className="mb-8">
                    <h2 className="text-[26px] font-bold tracking-[-0.02em] text-gray-900 leading-[1.15]">
                      Create your account
                    </h2>
                    <p className="text-[15px] text-gray-500 mt-2 leading-relaxed">
                      Get started free. No credit card required.
                    </p>
                  </div>

                  {/* Google OAuth */}
                  <button
                    type="button"
                    onClick={handleGoogleOAuth}
                    disabled={oauthLoading || !signUp}
                    className="w-full h-[52px] flex items-center justify-center gap-3 bg-white border border-gray-200 rounded-xl text-[14px] font-medium text-gray-700 hover:bg-gray-50 hover:border-gray-300 hover:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.08)] active:scale-[0.99] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {oauthLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                    ) : (
                      <>
                        <GoogleIcon className="w-[18px] h-[18px]" />
                        Continue with Google
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-4 my-6">
                    <div className="flex-1 h-px bg-gray-100" />
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-[0.08em]">or</span>
                    <div className="flex-1 h-px bg-gray-100" />
                  </div>

                  <form onSubmit={handleSignUp} className="space-y-4">
                    {/* Name row */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="firstName" className="block text-[13px] font-medium text-gray-600 mb-2">
                          First name
                        </label>
                        <input
                          id="firstName"
                          type="text"
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          placeholder="Jane"
                          autoComplete="given-name"
                          className="w-full h-[52px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="lastName" className="block text-[13px] font-medium text-gray-600 mb-2">
                          Last name
                        </label>
                        <input
                          id="lastName"
                          type="text"
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          placeholder="Doe"
                          autoComplete="family-name"
                          className="w-full h-[52px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                        />
                      </div>
                    </div>

                    {/* Email */}
                    <div>
                      <label htmlFor="signup-email" className="block text-[13px] font-medium text-gray-600 mb-2">
                        Work email
                      </label>
                      <input
                        id="signup-email"
                        type="email"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setError(''); }}
                        placeholder="you@company.com"
                        required
                        autoComplete="email"
                        className="w-full h-[52px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                      />
                    </div>

                    {/* Password */}
                    <div>
                      <label htmlFor="signup-password" className="block text-[13px] font-medium text-gray-600 mb-2">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => { setPassword(e.target.value); setError(''); }}
                          placeholder="Create a strong password"
                          required
                          autoComplete="new-password"
                          className="w-full h-[52px] px-4 pr-12 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-0.5"
                          tabIndex={-1}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff className="w-[18px] h-[18px]" />
                          ) : (
                            <Eye className="w-[18px] h-[18px]" />
                          )}
                        </button>
                      </div>

                      {/* Password strength indicator */}
                      {password.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          className="mt-3 space-y-2"
                        >
                          <div className="flex gap-1.5">
                            {[1, 2, 3].map((level) => (
                              <div
                                key={level}
                                className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                                  passwordStrength >= level
                                    ? passwordStrength === 1
                                      ? 'bg-red-400'
                                      : passwordStrength === 2
                                        ? 'bg-amber-400'
                                        : 'bg-primary-500'
                                    : 'bg-gray-100'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            {[
                              { key: 'length', label: '8+ characters' },
                              { key: 'number', label: 'Number' },
                              { key: 'mixed', label: 'Mixed case' },
                            ].map(({ key, label }) => (
                              <span
                                key={key}
                                className={`text-[11px] flex items-center gap-1 transition-colors ${
                                  passwordChecks[key as keyof typeof passwordChecks]
                                    ? 'text-primary-600'
                                    : 'text-gray-400'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                                {label}
                              </span>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </div>

                    {error && (
                      <motion.p
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-[13px] text-red-600 font-medium"
                      >
                        {error}
                      </motion.p>
                    )}

                    <button
                      type="submit"
                      disabled={loading || !email.trim() || !password.trim() || !signUp}
                      className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 active:shadow-[0_1px_2px_rgba(37,211,102,0.2)] transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-none mt-1"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        'Create account'
                      )}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-[12px] text-gray-400 leading-relaxed">
                    By signing up, you agree to our{' '}
                    <a href="#" className="text-gray-500 hover:text-gray-700 underline underline-offset-2 transition-colors">Terms</a>
                    {' '}and{' '}
                    <a href="#" className="text-gray-500 hover:text-gray-700 underline underline-offset-2 transition-colors">Privacy Policy</a>.
                  </p>

                  <p className="mt-4 text-center text-[13px] text-gray-500">
                    Already have an account?{' '}
                    <Link href="/sign-in" className="text-primary-600 font-semibold hover:text-primary-700 transition-colors">
                      Sign in
                    </Link>
                  </p>
                </motion.div>
              )}

              {/* ═══ Step 2: Email Verification ═══ */}
              {step === 'verify' && (
                <motion.div key="verify" {...fadeSlide}>
                  <button
                    type="button"
                    onClick={() => { setStep('form'); setCode(''); setError(''); }}
                    className="flex items-center gap-1.5 text-[13px] text-gray-500 hover:text-gray-700 transition-colors mb-6 -ml-0.5 group"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
                    Back
                  </button>

                  <div className="text-center mb-8">
                    <div className="w-14 h-14 bg-primary-50 rounded-2xl flex items-center justify-center mx-auto mb-5">
                      <MessageCircle className="w-6 h-6 text-primary-600" />
                    </div>
                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-gray-900 mb-2">
                      Verify your email
                    </h2>
                    <p className="text-[14px] text-gray-500 leading-relaxed">
                      Enter the 6-digit code sent to<br />
                      <span className="text-gray-700 font-medium">{email}</span>
                    </p>
                  </div>

                  <form onSubmit={handleVerify} className="space-y-5">
                    <div>
                      <input
                        type="text"
                        value={code}
                        onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                        placeholder="000000"
                        required
                        autoFocus
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        maxLength={6}
                        className="w-full h-[56px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-center text-[24px] font-semibold text-gray-900 tracking-[0.3em] placeholder:text-gray-300 placeholder:tracking-[0.3em] shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                      />
                    </div>

                    {error && (
                      <motion.p
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-[13px] text-red-600 font-medium text-center"
                      >
                        {error}
                      </motion.p>
                    )}

                    <button
                      type="submit"
                      disabled={loading || code.length !== 6}
                      className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-none"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        'Verify & continue'
                      )}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-[13px] text-gray-400">
                    Didn&apos;t receive the code?{' '}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!signUp) return;
                        try {
                          await signUp.verifications.sendEmailCode();
                        } catch {}
                      }}
                      className="text-primary-600 font-semibold hover:text-primary-700 transition-colors"
                    >
                      Resend
                    </button>
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Trust badges */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, delay: 0.4 }}
            className="mt-6 flex items-center justify-center gap-5 text-[12px] text-gray-400"
          >
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-gray-300" />
              256-bit encrypted
            </span>
            <span className="w-1 h-1 bg-gray-200 rounded-full" />
            <span className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-gray-300" />
              SOC 2 compliant
            </span>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
