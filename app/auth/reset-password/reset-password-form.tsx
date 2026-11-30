'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, LoaderCircle, ScanLine, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { postJson } from '@/lib/auth-client';

export default function ResetPasswordForm() {
  const [checking, setChecking] = useState(true);
  const [sessionValid, setSessionValid] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    }).then((response) => {
      if (!response.ok) throw new Error('This password reset link is invalid or expired. Request a new one.');
      if (active) setSessionValid(true);
    }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Your reset session could not be verified.');
    }).finally(() => {
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await postJson('/api/account/password', { password });
      setUpdated(true);
      setPassword('');
      setConfirmation('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The password could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <Link className="auth-back" href="/auth"><ArrowLeft size={16}/>Back to sign in</Link>
    <section className="auth-card">
      <Link href="/" className="brand auth-brand"><span className="brand-mark"><ScanLine size={24}/></span>tracehire<span className="brand-dot">.</span></Link>
      <div className="eyebrow">ACCOUNT SECURITY</div>
      <h1>Choose a new password.</h1>
      <p className="auth-description">Use at least 12 characters. Your reset session is verified before this form can update your account.</p>
      {checking && <p className="notice" role="status"><LoaderCircle className="spin" size={16}/>Verifying reset session…</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {updated
        ? <div className="notice" role="status">Your password was updated. <Link href="/">Continue to your workspace</Link></div>
        : sessionValid && <form onSubmit={submit}>
          <div className="form-section">
            <label htmlFor="reset-password">New password</label>
            <input id="reset-password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)}/>
          </div>
          <div className="form-section">
            <label htmlFor="reset-password-confirmation">Confirm new password</label>
            <input id="reset-password-confirmation" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)}/>
          </div>
          <button className="button primary auth-submit" disabled={busy||checking}>{busy?<LoaderCircle className="spin" size={16}/>:<ShieldCheck size={16}/>} {busy?'Updating…':'Update password'}</button>
        </form>}
    </section>
  </main>;
}
