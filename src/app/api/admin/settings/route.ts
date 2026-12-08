import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  DEFAULT_PORTAL_DISABLED_MESSAGE,
  getPortalAvailability,
  getReleaseWindowMode,
  normalizeReleaseWindowMode,
  setPortalAvailability,
  setReleaseWindowMode,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [releaseWindowMode, portalAvailability] = await Promise.all([
    getReleaseWindowMode(),
    getPortalAvailability(),
  ]);
  return NextResponse.json({ releaseWindowMode, portalAvailability });
}

export async function POST(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      releaseWindowMode?: string;
      portalDisabled?: boolean;
      portalDisabledMessage?: string;
    };

    if (typeof body.releaseWindowMode === "string") {
      const mode = normalizeReleaseWindowMode(body.releaseWindowMode);
      await setReleaseWindowMode(mode);
    }

    if (
      typeof body.portalDisabled === "boolean" ||
      typeof body.portalDisabledMessage === "string"
    ) {
      const current = await getPortalAvailability();
      await setPortalAvailability({
        disabled:
          typeof body.portalDisabled === "boolean"
            ? body.portalDisabled
            : current.disabled,
        message:
          typeof body.portalDisabledMessage === "string"
            ? body.portalDisabledMessage.trim() || DEFAULT_PORTAL_DISABLED_MESSAGE
            : current.message,
      });
    }

    const [releaseWindowMode, portalAvailability] = await Promise.all([
      getReleaseWindowMode(),
      getPortalAvailability(),
    ]);
    return NextResponse.json({
      ok: true,
      releaseWindowMode,
      portalAvailability,
    });
  } catch (err) {
    console.error("Settings update error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to save portal settings.",
      },
      { status: 500 }
    );
  }
}
