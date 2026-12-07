import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { deleteDatasetById, getDatabaseSummary } from "@/lib/storage";

export const runtime = "nodejs";

export async function DELETE(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const examId = req.nextUrl.searchParams.get("examId")?.trim();
  if (!examId) {
    return NextResponse.json(
      { error: "Missing examId query parameter." },
      { status: 400 }
    );
  }

  try {
    await deleteDatasetById(examId);
    const summary = await getDatabaseSummary();
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    console.error("Delete shift error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete exam shift.",
      },
      { status: 500 }
    );
  }
}
