import { useState } from 'react';
import {
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { KeyRound, LogIn, LogOut, MailCheck, ShieldAlert, ShieldCheck } from 'lucide-react';
import { getFirebaseClients } from '../firebase';
import { authErrorCode, isRealSignInFailure, recordSignInFailure } from '../services/activityLog';
import { HELP_TEXT } from '../help/helpText';
import { Field } from './ui/StudioControls';

export type LoginScreenMode = 'unauthenticated' | 'unverified' | 'unprovisioned' | 'disabled';

interface LoginScreenProps {
  mode: LoginScreenMode;
  email?: string;
  uid?: string;
  statusMessage?: string;
  onBootstrapAdmin?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
}

export default function LoginScreen({
  mode,
  email,
  uid,
  statusMessage,
  onBootstrapAdmin,
  onSignOut,
}: LoginScreenProps) {
  const [authEmail, setAuthEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clients = getFirebaseClients();
    if (!clients) {
      setError('Firebase configuration is missing.');
      return;
    }
    setBusy(true);
    setError('');
    setInfoMsg('');
    try {
      await signInWithEmailAndPassword(clients.auth, authEmail.trim(), password);
    } catch (err) {
      // Activity log (2026-12-17): the server keeps a masked address and the error code, never the password.
      void recordSignInFailure(authEmail.trim(), authErrorCode(err), 'password');
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordReset() {
    const cleanEmail = (authEmail || email || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your invited work email above first to receive a password-setup link.');
      return;
    }
    const clients = getFirebaseClients();
    if (!clients) {
      setError('Firebase configuration is missing.');
      return;
    }
    setBusy(true);
    setError('');
    setInfoMsg('');
    try {
      await sendPasswordResetEmail(clients.auth, cleanEmail);
      setInfoMsg(`If ${cleanEmail} has been invited by an Admin, a password-setup link was sent to its inbox.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password-setup email.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendVerification() {
    const clients = getFirebaseClients();
    if (!clients?.auth.currentUser) {
      setError('Sign in first to verify your email address.');
      return;
    }
    setBusy(true);
    setError('');
    setInfoMsg('');
    try {
      await sendEmailVerification(clients.auth.currentUser);
      setInfoMsg(`Verification email sent to ${clients.auth.currentUser.email}. Refresh after clicking the link.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    const clients = getFirebaseClients();
    if (!clients) {
      setError('Firebase configuration is missing.');
      return;
    }
    setBusy(true);
    setError('');
    setInfoMsg('');
    try {
      await signInWithPopup(clients.auth, new GoogleAuthProvider());
    } catch (err) {
      const code = authErrorCode(err);
      if (isRealSignInFailure(code)) void recordSignInFailure('', code, 'google');
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBootstrap() {
    if (!onBootstrapAdmin) return;
    setBusy(true);
    setError('');
    try {
      await onBootstrapAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize Admin.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-50 px-4 py-12 text-slate-900">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-900 text-base font-black text-white">
            BS
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900">Brand Studio Cloud</h1>
            <p className="text-xs text-slate-500">Invite-Only Multi-Brand Workspace</p>
          </div>
        </div>

        {(error || statusMessage) && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
            {error || statusMessage}
          </div>
        )}

        {infoMsg && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
            {infoMsg}
          </div>
        )}

        {mode === 'unauthenticated' && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-extrabold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4 text-teal-700" /> Continue with Google
            </button>

            <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <div className="h-px flex-1 bg-stone-200" />
              or invited email
              <div className="h-px flex-1 bg-stone-200" />
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3 text-xs">
              <Field label="Work Email" helpId="auth.email">
                <input
                  required
                  type="email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder={HELP_TEXT['auth.email'].placeholder}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal"
                />
              </Field>

              <Field label="Password" helpId="auth.password">
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={HELP_TEXT['auth.password'].placeholder}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal"
                />
              </Field>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {busy ? 'Signing in…' : 'Sign In with Email'}
              </button>
            </form>

            <button
              type="button"
              disabled={busy}
              onClick={handlePasswordReset}
              className="w-full text-center text-xs font-bold text-teal-700 hover:underline disabled:opacity-50"
            >
              Invited via email or forgot password? Send setup link
            </button>
          </div>
        )}

        {mode === 'unverified' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 space-y-1.5">
              <p className="flex items-center gap-1.5 font-extrabold">
                <MailCheck className="h-4 w-4 text-amber-700" /> Email Ownership Verification Required
              </p>
              <p>
                To prevent email squatting, Brand Studio requires verified email ownership ({email || uid}) before accessing workspace data.
              </p>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSendVerification}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <MailCheck className="h-4 w-4" /> Send Verification Email
            </button>

            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            )}
          </div>
        )}

        {mode === 'unprovisioned' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 space-y-1.5">
              <p className="flex items-center gap-1.5 font-extrabold">
                <ShieldAlert className="h-4 w-4 text-amber-700" /> Waiting for Admin Role Provisioning
              </p>
              <p>
                Your account is verified, but a Brand Studio Admin has not assigned your brand roles yet.
              </p>
              {email && (
                <p className="pt-1 font-mono text-[11px] text-amber-900">
                  Email: {email}
                  {uid ? ` · UID: ${uid}` : ''}
                </p>
              )}
            </div>

            {onBootstrapAdmin && (
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2">
                <p className="font-extrabold text-slate-800">First-Time Setup?</p>
                <p className="text-slate-600">
                  If this is a brand-new Firebase project with zero team members yet, claim the initial Admin seat.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBootstrap}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {busy ? 'Checking workspace…' : 'Initialize First Admin'}
                </button>
              </div>
            )}

            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            )}
          </div>
        )}

        {mode === 'disabled' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 space-y-1">
              <p className="font-extrabold">Account Inactive</p>
              <p>Your Brand Studio profile ({email || uid}) is currently disabled or awaiting activation by an Admin.</p>
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            )}
          </div>
        )}

        <p className="border-t border-stone-100 pt-3 text-[11px] text-slate-500">
          Public sign-up is disabled. Only Admins can invite teammates via Team &amp; Roles; verified email ownership is enforced.
        </p>
      </div>
    </div>
  );
}
