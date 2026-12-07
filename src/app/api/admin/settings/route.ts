import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  getReleaseWindowMode,
  normalizeReleaseWindowMode,
  setReleaseWindowMode,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const releaseWindowMode = await getReleaseWindowMode();
  return NextResponse.json({ releaseWindowMode });
}

export async function POST(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { releaseWindowMode?: string };
    const mode = normalizeReleaseWindowMode(body.releaseWindowMode);
    await setReleaseWindowMode(mode);
    return NextResponse.json({ ok: true, releaseWindowMode: mode });
  } catch (err) {
    console.error("Settings update error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to save release window setting.",
      },
      { status: 500 }
    );
  }
}
