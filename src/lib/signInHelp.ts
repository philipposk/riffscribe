/**
 * What signing in needs to say when it goes wrong, or before it can. Plain functions with no
 * imports, so scripts/verify-signin.mjs can load them as they are.
 */

/**
 * The browsers inside other apps, where a link sent in a chat opens. Google refuses to sign anyone
 * in there, so only the email code works.
 */
export function insideAnotherApp(userAgent: string): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Messenger|Snapchat|TikTok|musical_ly|BytedanceWebview|\bLine\/|MicroMessenger|LinkedInApp|; wv\)/.test(userAgent);
}

/** The code as typed or pasted, without the spaces and dashes; null until it can be one. */
export function codeIn(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(digits) ? digits : null;
}

/** A sentence for what Supabase answered. */
export function signInError(e: unknown): string {
  const { code, status, message } = (e ?? {}) as { code?: string; status?: number; message?: string };
  if (code === "otp_expired" || /expired|invalid.*(otp|token)/i.test(message ?? "")) {
    return "That code is wrong or too old. Check the newest email, or ask for a new one.";
  }
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429) {
    return "Too many emails were asked for. Wait a minute, then try again.";
  }
  if (code === "email_address_invalid" || code === "validation_failed") return "That email address does not look right.";
  if (/fetch|network|load failed/i.test(message ?? "")) return "No connection. Check your internet and try again.";
  return message || "That did not work. Try again.";
}

/**
 * Coming back from a sign-in link or from Google without being signed in: what to say, or null when
 * the address holds no sign-in. An email link works once, for an hour, and only in the browser that
 * asked for it; the code in the same email works anywhere.
 */
export function failedReturn(search: string, hash: string, signedIn: boolean): string | null {
  if (signedIn) return null;
  const q = new URLSearchParams(search), h = new URLSearchParams(hash.replace(/^#/, ""));
  const error = q.get("error") ?? h.get("error");
  if ((q.get("error_code") ?? h.get("error_code")) === "otp_expired") {
    return "That sign-in link has been used or is too old. Ask for a new email here and type the code that is in it.";
  }
  if (error) return "Signing in did not finish. Try again, or use the code we can email you.";
  if (q.get("code")) {
    return "That sign-in link only works in the browser that asked for it. Ask for a new email here and type the code that is in it.";
  }
  return null;
}
