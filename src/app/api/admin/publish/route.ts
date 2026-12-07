import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getDatabaseSummary, publishSeatingData } from "@/lib/storage";
import type { ParsedSeatingData } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      parsed?: ParsedSeatingData;
      mode?: "replace" | "append";
    };

    if (!body.parsed || !Array.isArray(body.parsed.seats) || !Array.isArray(body.parsed.rooms)) {
      return NextResponse.json(
        { error: "Invalid parsed seating payload." },
        { status: 400 }
      );
    }

    const mode = body.mode === "append" ? "append" : "replace";
    await publishSeatingData(body.parsed, mode);
    const summary = await getDatabaseSummary();

    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    console.error("Publish error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to publish seating data.",
      },
      { status: 500 }
    );
  }
}
