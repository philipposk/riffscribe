/** The server split's settings, and the graphics card's two web addresses (server/splitter/app.py on Modal). */
import { serviceClient } from "@/lib/supabase/server";
import type { SplitDeps, Splitter } from "./flow";

const START = process.env.SPLITTER_START_URL;
const STATUS = process.env.SPLITTER_STATUS_URL;
const KEY = process.env.SPLITTER_KEY;
const SECRET = process.env.SPLITTER_SECRET;

/** All of it or nothing: with any setting missing the studio does not offer this split. */
export function splitConfigured(): boolean {
  return Boolean(START && STATUS && KEY && SECRET && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function ask<T>(url: string, init: RequestInit, ms: number): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", "Modal-Key": KEY!, "Modal-Secret": SECRET! },
    signal: AbortSignal.timeout(ms),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`splitter answered ${res.status}`);
  return (await res.json()) as T;
}

const splitter: Splitter = {
  start: (job) => ask(START!, { method: "POST", body: JSON.stringify(job) }, 45_000),
  status: (id) => ask(`${STATUS!}?id=${encodeURIComponent(id)}`, { method: "GET" }, 25_000),
};

export const splitDeps = (): SplitDeps => ({
  db: serviceClient(),
  splitter,
  log: (m) => console.error(`[split] ${m}`),
});
