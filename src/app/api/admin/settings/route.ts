import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  DEFAULT_PORTAL_DISABLED_MESSAGE,
  getExamNotice,
  getPortalAvailability,
  getReleaseWindowMode,
  normalizeReleaseWindowMode,
  setExamNotice,
  setPortalAvailability,
  setReleaseWindowMode,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [releaseWindowMode, portalAvailability, examNotice] = await Promise.all([
    getReleaseWindowMode(),
    getPortalAvailability(),
    getExamNotice(),
  ]);
  return NextResponse.json({ releaseWindowMode, portalAvailability, examNotice });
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
      examNotice?: { active?: boolean; message?: string };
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

    if (body.examNotice && typeof body.examNotice === "object") {
      const currentNotice = await getExamNotice();
      const nextActive =
        typeof body.examNotice.active === "boolean"
          ? body.examNotice.active
          : currentNotice.active;
      const nextMessage =
        typeof body.examNotice.message === "string"
          ? body.examNotice.message
          : currentNotice.message;
      await setExamNotice({
        active: nextActive,
        message: nextMessage,
      });
    }

    const [releaseWindowMode, portalAvailability, examNotice] = await Promise.all([
      getReleaseWindowMode(),
      getPortalAvailability(),
      getExamNotice(),
    ]);
    return NextResponse.json({
      ok: true,
      releaseWindowMode,
      portalAvailability,
      examNotice,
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
