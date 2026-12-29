/** One split: POST starts the graphics card, GET asks how it is going, DELETE deletes its sound files. */
import { NextResponse } from "next/server";

import { check, finish, go, type Reply, type SplitDeps } from "@/lib/split/flow";
import { splitConfigured, splitDeps } from "@/lib/split/server";
import { caller, fromOtherOrigin } from "@/lib/supabase/server";

export const runtime = "nodejs";
/** The splitter's own web address may take a while to wake up. */
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function step(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
  run: (deps: SplitDeps, userId: string, id: string) => Promise<Reply>
) {
  if (!splitConfigured()) return NextResponse.json({ error: "The instrument split is not available right now." }, { status: 503 });
  if (fromOtherOrigin(req)) return NextResponse.json({ error: "Wrong site." }, { status: 403 });
  const who = await caller(req, { cookie: false });
  if (!who) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "That split was not found." }, { status: 404 });
  try {
    const { status, body } = await run(splitDeps(), who.user.id, id);
    return NextResponse.json(body, { status });
  } catch (e) {
    console.error("[split]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Something went wrong on our side. Try again." }, { status: 502 });
  }
}

type Ctx = { params: Promise<{ id: string }> };
export const POST = (req: Request, ctx: Ctx) => step(req, ctx, go);
export const GET = (req: Request, ctx: Ctx) => step(req, ctx, check);
export const DELETE = (req: Request, ctx: Ctx) => step(req, ctx, finish);
