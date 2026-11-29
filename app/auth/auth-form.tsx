'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, LoaderCircle, ScanLine, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { postJson } from '@/lib/auth-client';

export default function AuthForm() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        if (response.ok) window.location.replace('/');
      })
      .catch(() => undefined);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await postJson<{
        authenticated: boolean;
        confirmationRequired?: boolean;
        message?: string;
      }>(`/api/auth/${mode}`, { email, password, ...(mode === 'signup' && name ? { name } : {}) });
      if (result.confirmationRequired) {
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
      <h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace access.'}</h1>
      <p className="auth-description">Sign in securely to access your saved candidates and evidence reports.</p>
      <div className="auth-tabs" role="tablist" aria-label="Authentication">
        <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => setMode('signin')}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => setMode('signup')}>Create account</button>
      </div>
      <form onSubmit={submit}>
        {mode === 'signup' && <div className="form-section"><label htmlFor="auth-name">Name (optional)</label><input id="auth-name" autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)}/></div>}
        <div className="form-section"><label htmlFor="auth-email">Email</label><input id="auth-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)}/></div>
        <div className="form-section"><label htmlFor="auth-password">Password</label><input id="auth-password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? 12 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)}/>{mode === 'signup' && <small>Use at least 12 characters.</small>}</div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        <button className="button primary auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:<ShieldCheck size={16}/>} {busy?'Please wait…':mode==='signin'?'Sign in securely':'Create account'}</button>
      </form>
      <p className="auth-privacy"><ShieldCheck size={15}/>Session tokens are protected in HttpOnly cookies.</p>
      <Link className="text-button auth-link" href="/auth/link">Link an existing ChatGPT workspace</Link>
    </section>
  </main>;
}
