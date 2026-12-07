import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  createAdminSessionCookieValue,
  getAdminCookieOptions,
  getAdminPasswordConfig,
  getClearAdminCookieOptions,
  isAdminAuthenticated,
} from "@/lib/auth";
import { getDatabaseSummary, getReleaseWindowMode } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const { password, isDevFallback } = getAdminPasswordConfig();
  const authenticated = await isAdminAuthenticated();

  if (!authenticated) {
    return NextResponse.json({
      authenticated: false,
      passwordConfigured: password !== null,
      isDevFallback,
    });
  }

  try {
    const [summary, releaseWindowMode] = await Promise.all([
      getDatabaseSummary(),
      getReleaseWindowMode(),
    ]);
    return NextResponse.json({
      authenticated: true,
      passwordConfigured: true,
      isDevFallback,
      summary,
      releaseWindowMode,
    });
  } catch (err) {
    return NextResponse.json({
      authenticated: true,
      passwordConfigured: true,
      isDevFallback,
      summaryError: err instanceof Error ? err.message : "Failed to read database.",
    });
  }
}

export async function POST(req: NextRequest) {
  const { password, isDevFallback } = getAdminPasswordConfig();
  if (!password) {
    return NextResponse.json(
      {
        error:
          "ADMIN_PASSWORD is not configured in environment variables. Set ADMIN_PASSWORD in Vercel project settings.",
      },
      { status: 500 }
    );
  }

  let body: { password?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const submitted = (body.password ?? "").trim();
  const a = Buffer.from(submitted);
  const b = Buffer.from(password);
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!valid) {
    return NextResponse.json(
      { error: "Incorrect admin password." },
      { status: 401 }
    );
  }

  const cookieVal = createAdminSessionCookieValue();
  if (!cookieVal) {
    return NextResponse.json(
      { error: "Unable to initialize admin session." },
      { status: 500 }
    );
  }

  const [summary, releaseWindowMode] = await Promise.all([
    getDatabaseSummary(),
    getReleaseWindowMode(),
  ]);
  const res = NextResponse.json({
    authenticated: true,
    isDevFallback,
    summary,
    releaseWindowMode,
  });
  res.cookies.set(getAdminCookieOptions(cookieVal));
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(getClearAdminCookieOptions());
  return res;
}
