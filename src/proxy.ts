import { type NextRequest, NextResponse } from "next/server";

/**
 * This app can remove followers from a real account, so only its own pages, opened
 * on this computer, may call the API. Without this, any website open in another tab
 * could start a job.
 */
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** These don't touch the browser or your saved data, so they also work when hosted. */
const ANYWHERE = ["/api/ai/", "/api/instagram/image"];

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const refuse = (error: string) => NextResponse.json({ error }, { status: 403 });

  if (origin && URL.parse(origin)?.host !== host) return refuse("Request came from another website.");
  if (site && site !== "same-origin" && site !== "none") return refuse("Request came from another website.");

  const path = request.nextUrl.pathname;
  if (!LOCAL.has(host.replace(/:\d+$/, "")) && !ANYWHERE.some((p) => path.startsWith(p))) {
    return refuse("Open the app on the computer it runs on, at http://localhost:3000.");
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
