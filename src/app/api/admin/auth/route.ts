import { NextRequest, NextResponse } from "next/server";
import {
  createAdminSessionCookieValue,
  getAdminCookieOptions,
  getAuthConfigStatus,
  getClearAdminCookieOptions,
  isAdminAuthenticated,
  verifyAdminPassword,
} from "@/lib/auth";
import { getDatabaseSummary, getReleaseWindowMode } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const { passwordConfigured, isDevFallback } = await getAuthConfigStatus();
  const authenticated = await isAdminAuthenticated();

  if (!authenticated) {
    return NextResponse.json({
      authenticated: false,
      passwordConfigured,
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
  let body: { password?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const submitted = (body.password ?? "").trim();
  const { valid, passwordConfigured, isDevFallback } =
    await verifyAdminPassword(submitted);

  if (!passwordConfigured) {
    return NextResponse.json(
      {
        error:
          "ADMIN_PASSWORD is not configured in environment variables. Set ADMIN_PASSWORD in Vercel project settings.",
      },
      { status: 500 }
    );
  }

  if (!valid) {
    return NextResponse.json(
      { error: "Incorrect admin password." },
      { status: 401 }
    );
  }

  const cookieVal = await createAdminSessionCookieValue();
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
