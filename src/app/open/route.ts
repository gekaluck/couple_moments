import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";

// Keep the target (including the comment anchor) through login, even when
// the session cookie exists but has expired. The destination checks membership.
export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("to");
  if (!target || !/^\/(?:events\/[\w-]+(?:#event-comments)?|spaces\/[\w-]+\/(?:ideas\/[\w-]+(?:#idea-comments)?|calendar|settings#notifications))$/.test(target)) {
    return new Response(null, { status: 400 });
  }
  const path = await getSessionUserId() ? target : "/login?redirect=" + encodeURIComponent(target);
  return NextResponse.redirect(new URL(path, request.url), { headers: { "Cache-Control": "no-store" } });
}
