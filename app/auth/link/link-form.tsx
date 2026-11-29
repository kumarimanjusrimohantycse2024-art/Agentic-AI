'use client';

import { useState } from 'react';
import { ArrowLeft, Copy, LoaderCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { postJson } from '@/lib/auth-client';

export default function AuthLink() {
  const [code, setCode] = useState('');
  const [generated, setGenerated] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function createCode() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await postJson<{ code: string; expiresAt: string }>('/api/auth/link-code', {});
      setGenerated(result.code);
      setExpiresAt(result.expiresAt);
      setMessage('Copy this one-time code and enter it after signing in with Supabase. It expires in 15 minutes.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create an account-link code.');
    } finally {
      setBusy(false);
    }
  }

  async function redeem(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await postJson('/api/auth/link', { code: code.trim() });
      setMessage('Your existing workspace is linked. Return to Tracehire to continue.');
      setCode('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not link accounts.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-page">
    <Link className="auth-back" href="/"><ArrowLeft size={16}/>Back to Tracehire</Link>
    <section className="auth-card">
      <div className="eyebrow">ACCOUNT LINKING</div>
      <h1>Keep your existing workspace.</h1>
      <p className="auth-description">Linking requires proof of access to the trusted ChatGPT session and the Supabase account. Email addresses are never used to link accounts.</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {message && <p className="notice" role="status">{message}</p>}
      {generated ? <div className="link-code"><code>{generated}</code><button className="button small" onClick={() => navigator.clipboard.writeText(generated)}><Copy size={14}/>Copy</button><small>Expires {new Date(expiresAt).toLocaleTimeString()}.</small></div> : <button className="button" disabled={busy} onClick={createCode}>{busy?<LoaderCircle className="spin" size={16}/>:<ShieldCheck size={16}/>} Create code from trusted ChatGPT session</button>}
      <form onSubmit={redeem} className="auth-link-form">
        <div className="form-section"><label htmlFor="link-code">One-time link code</label><input id="link-code" autoComplete="off" maxLength={43} value={code} onChange={(event) => setCode(event.target.value)}/></div>
        <button className="button primary" disabled={busy||code.trim().length!==43}>{busy?<LoaderCircle className="spin" size={16}/>:<ShieldCheck size={16}/>} Link this Supabase account</button>
      </form>
      <p className="auth-privacy"><ShieldCheck size={15}/>Codes expire, are single-use, and are stored only as hashes.</p>
      <Link className="text-button auth-link" href="/auth">Sign in or create a Supabase account</Link>
    </section>
  </main>;
}
