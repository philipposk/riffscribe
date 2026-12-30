"use client";
/** Google, or a code by email. There are no passwords. */
import { useId, useState, useSyncExternalStore } from "react";
import { Loader2, User } from "lucide-react";

import { db, signInWithCode, signInWithEmail, signInWithGoogle } from "@/lib/store/charts";
import { codeIn, insideAnotherApp, signInError } from "@/lib/signInHelp";
import { useIsNative } from "@/lib/native";
import { GoogleIdentityButton } from "@/components/GoogleIdentityButton";

const noChange = () => () => {};

/** Where the last code went. Kept for this tab: a phone often reloads the page while you are in your mail. */
const SENT = "riffscribe:code-sent";
const SENT_LASTS_MS = 3600_000;

function lastSent(): string | null {
  try {
    const { to, at } = JSON.parse(sessionStorage.getItem(SENT) ?? "{}") as { to?: string; at?: number };
    return to && at && Date.now() - at < SENT_LASTS_MS ? to : null;
  } catch {
    return null;
  }
}

function keepSent(to: string | null): void {
  try {
    if (to) sessionStorage.setItem(SENT, JSON.stringify({ to, at: Date.now() }));
    else sessionStorage.removeItem(SENT);
  } catch { /* only means asking again after a reload */ }
}

export default function SignIn({ stacked = false }: { stacked?: boolean }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  /** The address the code went to; null until one is sent. */
  const [sentTo, setSentTo] = useState<string | null>(lastSent);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Our own phone app is also a browser inside an app, but it signs in with Google outside itself.
  const native = useIsNative();
  const inApp = useSyncExternalStore(noChange, () => insideAnotherApp(navigator.userAgent), () => false) && !native;

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(signInError(e));
    } finally {
      setBusy(null);
    }
  }

  const send = (to: string) => run("email", async () => {
    await signInWithEmail(to);
    setCode("");
    keepSent(to);
    setSentTo(to);
  });
  const digits = codeIn(code);
  const row = stacked ? "flex flex-col gap-2" : "flex flex-wrap items-center gap-2";

  if (sentTo) {
    return (
      <div>
        <p className="mb-2 text-sm text-white/70">
          We sent a code to <b className="break-all">{sentTo}</b>. It comes from 6x7 and can take a minute. Look in spam too.
        </p>
        <form className={row} onSubmit={(e) => { e.preventDefault(); if (digits && !busy) void run("code", async () => { await signInWithCode(sentTo, digits); keepSent(null); }); }}>
          <label htmlFor={`${id}-code`} className="sr-only">Code from the email</label>
          <input
            id={`${id}-code`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            className="min-w-0 flex-1 text-sm"
            placeholder="Code from the email"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="submit" className="btn btn-primary justify-center" disabled={!digits || !!busy}>
            {busy === "code" ? <Loader2 className="animate-spin" size={15} /> : null}
            Sign in
          </button>
        </form>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-faint">
          <button type="button" className="underline underline-offset-2" disabled={!!busy} onClick={() => void send(sentTo)}>Send it again</button>
          <button type="button" className="underline underline-offset-2" disabled={!!busy} onClick={() => { keepSent(null); setSentTo(null); setError(null); }}>Use another address</button>
        </p>
        {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
      </div>
    );
  }

  return (
    <div>
      {inApp && (
        <p className="mb-2 text-xs text-faint">
          Google sign-in does not work inside another app. Use your email here, or open this page in Safari or Chrome.
        </p>
      )}
      <form className={row} onSubmit={(e) => { e.preventDefault(); if (email.includes("@") && !busy) void send(email.trim()); }}>
        {/* Stay on this page: useAccount follows the new session in place, and a
            reload would drop unsaved studio work (sections, loop, note edits). */}
        {!inApp && (
          <>
            <GoogleIdentityButton getSupabase={db} onSignedIn={() => {}} onError={setError}>
              <button type="button" className="btn justify-center" disabled={!!busy} onClick={() => void run("google", signInWithGoogle)}>
                {busy === "google" ? <Loader2 className="animate-spin" size={15} /> : <User size={15} />}
                Continue with Google
              </button>
            </GoogleIdentityButton>
            <span className="text-center text-xs text-faint">or</span>
          </>
        )}
        <label htmlFor={`${id}-email`} className="sr-only">Email address</label>
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          className="min-w-0 flex-1 text-sm"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button type="submit" className="btn justify-center" disabled={!email.includes("@") || !!busy}>
          {busy === "email" ? <Loader2 className="animate-spin" size={15} /> : null}
          Email me a code
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
    </div>
  );
}
