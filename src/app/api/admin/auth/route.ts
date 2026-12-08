import { NextRequest, NextResponse } from "next/server";
import {
  createAdminSessionCookieValue,
  getAdminCookieOptions,
  getAuthConfigStatus,
  getClearAdminCookieOptions,
  isAdminAuthenticated,
  verifyAdminPassword,
} from "@/lib/auth";
import {
  getDatabaseSummary,
  getExamNotice,
  getPortalAvailability,
  getReleaseWindowMode,
} from "@/lib/storage";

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
    const [summary, releaseWindowMode, portalAvailability, examNotice] =
      await Promise.all([
        getDatabaseSummary(),
        getReleaseWindowMode(),
        getPortalAvailability(),
        getExamNotice(),
      ]);
    return NextResponse.json({
      authenticated: true,
      passwordConfigured: true,
      isDevFallback,
      summary,
      releaseWindowMode,
      portalAvailability,
      examNotice,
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
          "Coordinator portal credentials are not configured. Please contact the system administrator.",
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

  const [summary, releaseWindowMode, portalAvailability, examNotice] =
    await Promise.all([
      getDatabaseSummary(),
      getReleaseWindowMode(),
      getPortalAvailability(),
      getExamNotice(),
    ]);
  const res = NextResponse.json({
    authenticated: true,
    isDevFallback,
    summary,
    releaseWindowMode,
    portalAvailability,
    examNotice,
  });
  res.cookies.set(getAdminCookieOptions(cookieVal));
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(getClearAdminCookieOptions());
  return res;
}
