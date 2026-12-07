import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { clearAllSeatingData, getDatabaseSummary } from "@/lib/storage";

export const runtime = "nodejs";

export async function POST() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await clearAllSeatingData();
    const summary = await getDatabaseSummary();
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    console.error("Clear error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to clear seating data.",
      },
      { status: 500 }
    );
  }
}
