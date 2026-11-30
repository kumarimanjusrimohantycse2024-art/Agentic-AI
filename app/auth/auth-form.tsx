'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, LoaderCircle, ScanLine, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { postJson } from '@/lib/auth-client';

export default function AuthForm() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'recover'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionCheckError, setSessionCheckError] = useState('');
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    }).then((response) => {
      if (response.ok) {
        window.location.replace('/');
        return;
      }
      if (response.status !== 401) throw new Error('Your saved session could not be checked.');
    }).catch(() => {
      if (active) setSessionCheckError('Could not check your existing session. You can retry or continue signing in.');
    }).finally(() => {
      if (active) setCheckingSession(false);
    });
    return () => { active = false; };
  }, [sessionCheckAttempt]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await postJson<{
        authenticated: boolean;
        confirmationRequired?: boolean;
        accepted?: boolean;
        message?: string;
      }>(
        mode === 'recover' ? '/api/auth/recovery' : `/api/auth/${mode}`,
        mode === 'recover'
          ? { email }
          : { email, password, ...(mode === 'signup' && name ? { name } : {}) },
      );
      if (result.confirmationRequired || result.accepted) {
        setMessage(result.message || 'Check your email to confirm your account.');
        return;
      }
      window.location.replace('/');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <Link className="auth-back" href="/"><ArrowLeft size={16}/>Back to Tracehire</Link>
    <section className="auth-card">
      <Link href="/" className="brand auth-brand"><span className="brand-mark"><ScanLine size={24}/></span>tracehire<span className="brand-dot">.</span></Link>
      <div className="eyebrow">PRIVATE RECRUITING WORKSPACE</div>
      <h1>{mode === 'signin' ? 'Welcome back.' : mode === 'signup' ? 'Create your workspace access.' : 'Reset your password.'}</h1>
      <p className="auth-description">{mode === 'recover' ? 'Enter your account email. If an account exists, reset instructions will be requested.' : 'Sign in securely to access your saved candidates and evidence reports.'}</p>
      {mode === 'recover'
        ? <button className="text-button auth-back-link" type="button" onClick={() => {setMode('signin');setMessage('');setError('');}}> <ArrowLeft size={15}/>Back to sign in</button>
        : <div className="auth-tabs" role="tablist" aria-label="Authentication">
          <button type="button" role="tab" aria-selected={mode === 'signin'} disabled={busy} onClick={() => {setMode('signin');setMessage('');setError('');}}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === 'signup'} disabled={busy} onClick={() => {setMode('signup');setMessage('');setError('');}}>Create account</button>
        </div>}
      {checkingSession && <p className="notice" role="status"><LoaderCircle className="spin" size={16}/>Checking your saved session…</p>}
      {sessionCheckError && <p className="notice error" role="status">{sessionCheckError} <button type="button" className="text-button" onClick={() => {setCheckingSession(true);setSessionCheckError('');setSessionCheckAttempt((attempt) => attempt + 1);}}>Retry</button></p>}
      <form onSubmit={submit}>
        {mode === 'signup' && <div className="form-section"><label htmlFor="auth-name">Name (optional)</label><input id="auth-name" autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)}/></div>}
        <div className="form-section"><label htmlFor="auth-email">Email</label><input id="auth-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)}/></div>
        {mode !== 'recover' && <div className="form-section"><label htmlFor="auth-password">Password</label><input id="auth-password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? 12 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)}/>{mode === 'signup' && <small>Use at least 12 characters.</small>}</div>}
        {error && <p className="notice error" role="alert">{error}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        <button className="button primary auth-submit" disabled={busy||checkingSession}>{busy?<LoaderCircle className="spin" size={16}/>:<ShieldCheck size={16}/>} {busy?'Please wait…':mode==='signin'?'Sign in securely':mode==='signup'?'Create account':'Request reset instructions'}</button>
      </form>
      {mode === 'signin' && <button className="text-button auth-recovery-link" type="button" disabled={busy} onClick={() => {setMode('recover');setMessage('');setError('');}}>Forgot password?</button>}
      <p className="auth-privacy"><ShieldCheck size={15}/>Session tokens are protected in HttpOnly cookies.</p>
      <Link className="text-button auth-link" href="/auth/link">Link an existing ChatGPT workspace</Link>
    </section>
  </main>;
}
