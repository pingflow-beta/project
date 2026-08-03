'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { useSignIn, useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { MessageCircle, Shield, TrendingUp, Zap, Eye, EyeOff, Loader2, ArrowLeft } from 'lucide-react';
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

type AuthStep = 'form' | 'forgot-code' | 'forgot-verify' | 'new-password';

export default function SignInPage() {
  // Clerk v7 signal-based API: useSignIn() returns { signUp, errors, fetchStatus }
  const { signIn } = useSignIn() as any;
  const { isSignedIn } = useAuth();
  const router = useRouter();

  const [step, setStep] = useState<AuthStep>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState('');

  // Password reset state
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Redirect if already signed in
  useEffect(() => {
    if (isSignedIn) {
      router.push('/dashboard');
    }
  }, [isSignedIn, router]);

  // Clerk v7: signIn.password() handles identifier + password in a single call
  const handleSignIn = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signIn) {
      setError('Authentication service is not ready. Please refresh the page.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const result = await signIn.password({
        identifier: email,
        password,
      });

      if (result.error) {
        setError(getClerkErrorMessage(result.error, 'Invalid email or password.'));
        setLoading(false);
        return;
      }

      // If sign-in is complete, finalize the session
      if (signIn.status === 'complete') {
        await signIn.finalize();
        router.push('/dashboard');
      }
    } catch (err: any) {
      console.error('[SignIn] Error:', err);
      setError(getClerkErrorMessage(err, 'Invalid email or password. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [email, password, signIn, router]);

  const handleGoogleOAuth = useCallback(async () => {
    if (!signIn) return;
    setOauthLoading(true);
    try {
      // Clerk v7: use signIn.sso() — absolute URLs so Clerk redirects back to OUR app
      const origin = window.location.origin;
      await signIn.sso({
        strategy: 'oauth_google',
        redirectUrl: `${origin}/sso-callback`,
        redirectCallbackUrl: `${origin}/dashboard`,
      });
    } catch (err: any) {
      console.error('[SignIn] OAuth error:', err);
      setOauthLoading(false);
      setError('Could not connect to Google. Please try again.');
    }
  }, [signIn]);

  // Forgot password: send a magic code via email (using emailCode flow)
  // This signs the user in without their current password
  const handleForgotSendCode = useCallback(async () => {
    if (!signIn) return;
    setError('');
    setLoading(true);

    try {
      // Use emailCode.sendCode to send a one-time sign-in code
      const result = await signIn.emailCode.sendCode({ emailAddress: email });
      if (result?.error) {
        setError(getClerkErrorMessage(result.error, 'Could not send code. Please try again.'));
        setLoading(false);
        return;
      }
      setStep('forgot-verify');
    } catch (err: any) {
      console.error('[SignIn] Forgot password error:', err);
      setError(getClerkErrorMessage(err, 'Could not send code. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [email, signIn]);

  // Verify the email code and sign in
  const handleVerifyForgotCode = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signIn) return;
    setError('');
    setLoading(true);

    try {
      const result = await signIn.emailCode.verifyCode({ code: resetCode });
      if (result?.error) {
        setError(getClerkErrorMessage(result.error, 'Invalid code.'));
        setLoading(false);
        return;
      }

      // If complete, finalize and redirect
      if (signIn.status === 'complete') {
        await signIn.finalize();
        router.push('/dashboard');
        return;
      }

      // If needs new password, show that step
      if (signIn.status === 'needs_new_password') {
        setStep('new-password');
      }
    } catch (err: any) {
      console.error('[SignIn] Verify code error:', err);
      setError(getClerkErrorMessage(err, 'Invalid code. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [resetCode, signIn, router]);

  // Set a new password (if the flow requires it)
  const handleSetNewPassword = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signIn) return;
    setError('');
    setLoading(true);

    try {
      const result = await signIn.resetPasswordEmailCode.submitPassword({ password: newPassword });
      if (result?.error) {
        setError(getClerkErrorMessage(result.error, 'Could not set new password.'));
        setLoading(false);
        return;
      }

      if (signIn.status === 'complete') {
        await signIn.finalize();
        router.push('/dashboard');
      }
    } catch (err: any) {
      console.error('[SignIn] Set password error:', err);
      setError(getClerkErrorMessage(err, 'Could not set new password.'));
    } finally {
      setLoading(false);
    }
  }, [newPassword, signIn, router]);

  const handleBack = useCallback(() => {
    setStep('form');
    setPassword('');
    setResetCode('');
    setNewPassword('');
    setError('');
  }, []);

  // ── Shared animation config ──
  const fadeSlide = {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -8 },
    transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  };

  // Show spinner while redirecting if already signed in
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
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-primary-500/20 rounded-full blur-[120px] -translate-y-1/2 translate-x-1/4" />
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-primary-400/10 rounded-full blur-[100px] translate-y-1/3 -translate-x-1/4" />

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
            <h1 className="text-[40px] xl:text-[44px] font-bold text-white leading-[1.1] tracking-tight">
              Your campaigns<br />are waiting.
            </h1>
            <p className="text-gray-400 text-[16px] leading-relaxed max-w-sm">
              Pick up where you left off. Monitor live campaigns, check analytics, and scale your WhatsApp outreach.
            </p>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.25 }}
            className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.08] rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-gray-500 font-medium">Platform performance</span>
              <span className="inline-flex items-center gap-1.5 bg-primary-500/20 text-primary-400 text-[11px] font-semibold px-2.5 py-1 rounded-lg">
                <span className="w-1.5 h-1.5 bg-primary-400 rounded-full animate-pulse" />
                Live
              </span>
            </div>
            <div className="grid grid-cols-3 gap-6">
              {[
                { label: 'Delivery', value: '99.8%' },
                { label: 'Sent', value: '18.4M' },
                { label: 'Uptime', value: '99.9%' },
              ].map(({ label, value }) => (
                <div key={label}>
                  <span className="text-gray-500 text-[11px] block mb-1">{label}</span>
                  <span className="text-[22px] font-bold text-white tracking-tight">{value}</span>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>

        <div className="flex items-center gap-6 relative z-10">
          {[
            { icon: Shield, text: 'Anti-ban engine' },
            { icon: TrendingUp, text: 'Smart warmup' },
            { icon: Zap, text: 'Auto-scaling' },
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

        {/* Mobile logo */}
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
          {/* Card */}
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.02)] p-8 sm:p-10">

            <AnimatePresence mode="wait">
              {/* ═══ Main Sign-In Form (email + password) ═══ */}
              {step === 'form' && (
                <motion.div key="form" {...fadeSlide}>
                  <div className="mb-8">
                    <h2 className="text-[26px] font-bold tracking-[-0.02em] text-gray-900 leading-[1.15]">
                      Welcome back
                    </h2>
                    <p className="text-[15px] text-gray-500 mt-2 leading-relaxed">
                      Sign in to continue to your dashboard.
                    </p>
                  </div>

                  {/* Google OAuth */}
                  <button
                    type="button"
                    onClick={handleGoogleOAuth}
                    disabled={oauthLoading || !signIn}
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

                  {/* Divider */}
                  <div className="flex items-center gap-4 my-6">
                    <div className="flex-1 h-px bg-gray-100" />
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-[0.08em]">or</span>
                    <div className="flex-1 h-px bg-gray-100" />
                  </div>

                  {/* Email + Password form */}
                  <form onSubmit={handleSignIn} className="space-y-4">
                    <div>
                      <label htmlFor="email" className="block text-[13px] font-medium text-gray-600 mb-2">
                        Email address
                      </label>
                      <input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setError(''); }}
                        placeholder="you@company.com"
                        required
                        autoFocus
                        autoComplete="email"
                        className="w-full h-[52px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label htmlFor="password" className="block text-[13px] font-medium text-gray-600">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => { setStep('forgot-code'); setError(''); }}
                          className="text-[12px] font-medium text-gray-400 hover:text-primary-600 transition-colors"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => { setPassword(e.target.value); setError(''); }}
                          placeholder="Enter your password"
                          required
                          autoComplete="current-password"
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
                      disabled={loading || !email.trim() || !password.trim() || !signIn}
                      className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 active:shadow-[0_1px_2px_rgba(37,211,102,0.2)] transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-none mt-1"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        'Sign in'
                      )}
                    </button>
                  </form>

                  {/* Footer */}
                  <p className="mt-8 text-center text-[13px] text-gray-500">
                    Don&apos;t have an account?{' '}
                    <Link href="/sign-up" className="text-primary-600 font-semibold hover:text-primary-700 transition-colors">
                      Sign up
                    </Link>
                  </p>
                </motion.div>
              )}

              {/* ═══ Forgot Password — Send Code ═══ */}
              {step === 'forgot-code' && (
                <motion.div key="forgot-code" {...fadeSlide}>
                  <button
                    type="button"
                    onClick={handleBack}
                    className="flex items-center gap-1.5 text-[13px] text-gray-500 hover:text-gray-700 transition-colors mb-6 -ml-0.5 group"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
                    Back to sign in
                  </button>

                  <div className="mb-8">
                    <h2 className="text-[26px] font-bold tracking-[-0.02em] text-gray-900 leading-[1.15]">
                      Forgot your password?
                    </h2>
                    <p className="text-[15px] text-gray-500 mt-2 leading-relaxed">
                      {email ? (
                        <>We&apos;ll send a sign-in code to <span className="text-gray-700 font-medium">{email}</span></>
                      ) : (
                        'Enter your email to receive a sign-in code.'
                      )}
                    </p>
                  </div>

                  {!email && (
                    <div className="mb-5">
                      <label htmlFor="reset-email" className="block text-[13px] font-medium text-gray-600 mb-2">
                        Email address
                      </label>
                      <input
                        id="reset-email"
                        type="email"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setError(''); }}
                        placeholder="you@company.com"
                        required
                        autoFocus
                        className="w-full h-[52px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                      />
                    </div>
                  )}

                  {error && (
                    <motion.p
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-[13px] text-red-600 font-medium mb-4"
                    >
                      {error}
                    </motion.p>
                  )}

                  <button
                    type="button"
                    onClick={handleForgotSendCode}
                    disabled={loading || !email.trim() || !signIn}
                    className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      'Send sign-in code'
                    )}
                  </button>
                </motion.div>
              )}

              {/* ═══ Forgot Password — Verify Code ═══ */}
              {step === 'forgot-verify' && (
                <motion.div key="forgot-verify" {...fadeSlide}>
                  <button
                    type="button"
                    onClick={() => { setStep('forgot-code'); setResetCode(''); setError(''); }}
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
                      Check your email
                    </h2>
                    <p className="text-[14px] text-gray-500 leading-relaxed">
                      Enter the 6-digit code sent to<br />
                      <span className="text-gray-700 font-medium">{email}</span>
                    </p>
                  </div>

                  <form onSubmit={handleVerifyForgotCode} className="space-y-5">
                    <input
                      type="text"
                      value={resetCode}
                      onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                      placeholder="000000"
                      required
                      autoFocus
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      maxLength={6}
                      className="w-full h-[56px] px-4 bg-gray-50/80 border border-gray-200 rounded-xl text-center text-[24px] font-semibold text-gray-900 tracking-[0.3em] placeholder:text-gray-300 placeholder:tracking-[0.3em] shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                    />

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
                      disabled={loading || resetCode.length !== 6}
                      className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        'Verify & sign in'
                      )}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-[13px] text-gray-400">
                    Didn&apos;t receive the code?{' '}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!signIn) return;
                        try { await signIn.emailCode.sendCode({ emailAddress: email }); } catch {}
                      }}
                      className="text-primary-600 font-semibold hover:text-primary-700 transition-colors"
                    >
                      Resend
                    </button>
                  </p>
                </motion.div>
              )}

              {/* ═══ New Password (if required after code verification) ═══ */}
              {step === 'new-password' && (
                <motion.div key="new-password" {...fadeSlide}>
                  <div className="mb-8">
                    <h2 className="text-[26px] font-bold tracking-[-0.02em] text-gray-900 leading-[1.15]">
                      Set new password
                    </h2>
                    <p className="text-[15px] text-gray-500 mt-2 leading-relaxed">
                      Choose a strong password for your account.
                    </p>
                  </div>

                  <form onSubmit={handleSetNewPassword} className="space-y-5">
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => { setNewPassword(e.target.value); setError(''); }}
                        placeholder="New password (min 8 chars)"
                        required
                        autoFocus
                        autoComplete="new-password"
                        className="w-full h-[52px] px-4 pr-12 bg-gray-50/80 border border-gray-200 rounded-xl text-[15px] text-gray-900 placeholder:text-gray-400 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 hover:border-gray-300 hover:bg-white focus:border-primary-500 focus:ring-[3px] focus:ring-primary-500/10 focus:bg-white focus:shadow-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-0.5"
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                      </button>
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
                      disabled={loading || newPassword.length < 8}
                      className="w-full h-[52px] flex items-center justify-center bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl text-[15px] font-semibold shadow-[0_1px_3px_rgba(37,211,102,0.3),0_1px_2px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_14px_rgba(37,211,102,0.3),0_2px_4px_rgba(0,0,0,0.06)] hover:-translate-y-[1px] active:translate-y-0 transition-all duration-200 tracking-[-0.01em] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        'Set password & sign in'
                      )}
                    </button>
                  </form>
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
