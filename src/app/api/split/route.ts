/**
 * Splitting one instrument out of a song on a rented graphics card. Signed-in people only, with a
 * monthly limit (supabase/migrations/0008_splits.sql). The steps are in src/lib/split/flow.ts.
 *
 * GET: is it available, and how many are left this month. POST: start one.
 */
import { NextResponse } from "next/server";

import { begin, usage } from "@/lib/split/flow";
import { MAX_SPLIT_SECONDS, pickOf } from "@/lib/split/parts";
import { splitConfigured, splitDeps } from "@/lib/split/server";
import { caller, fromOtherOrigin } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!splitConfigured()) return NextResponse.json({ on: false });
  const who = await caller(req, { cookie: false });
  if (!who) return NextResponse.json({ on: true });
  const month = await usage(splitDeps(), who.user.id);
  return NextResponse.json(month ? { on: true, ...month } : { on: false });
}

export async function POST(req: Request) {
  if (!splitConfigured()) return NextResponse.json({ error: "The instrument split is not available right now." }, { status: 503 });
  if (fromOtherOrigin(req)) return NextResponse.json({ error: "Wrong site." }, { status: 403 });
  const who = await caller(req, { cookie: false });
  if (!who) return NextResponse.json({ error: "Sign in to split out an instrument." }, { status: 401 });

  const asked = (await req.json().catch(() => null)) as { instrument?: unknown; seconds?: unknown } | null;
  const pick = typeof asked?.instrument === "string" ? pickOf(asked.instrument) : undefined;
  const seconds = typeof asked?.seconds === "number" ? Math.ceil(asked.seconds) : 0;
  if (!pick) return NextResponse.json({ error: "Pick an instrument from the list." }, { status: 400 });
  if (!(seconds >= 1 && seconds <= MAX_SPLIT_SECONDS)) {
    return NextResponse.json({ error: "Songs up to 10 minutes only. Trim it to a loop first." }, { status: 400 });
  }
  const { status, body } = await begin(splitDeps(), who.user.id, pick.id, seconds);
  return NextResponse.json(body, { status });
}
