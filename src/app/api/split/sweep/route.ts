/** Hourly (vercel.json): deletes sound files a closed page left behind. Vercel sends CRON_SECRET. */
import { NextResponse } from "next/server";

import { sweep } from "@/lib/split/flow";
import { splitDeps } from "@/lib/split/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "no" }, { status: 401 });
  }
  // Files must go even while the split itself is switched off, so only the database is needed here.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ swept: 0 });
  const { status, body } = await sweep(splitDeps());
  return NextResponse.json(body, { status });
}
