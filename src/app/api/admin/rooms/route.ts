import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getRoomDetails, listPublishedRooms } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const examId = req.nextUrl.searchParams.get("examId");
    const pageNumberRaw = req.nextUrl.searchParams.get("pageNumber");

    if (examId && pageNumberRaw) {
      const pageNumber = Number(pageNumberRaw);
      if (!Number.isFinite(pageNumber)) {
        return NextResponse.json(
          { error: "Invalid pageNumber parameter." },
          { status: 400 }
        );
      }
      const detail = await getRoomDetails(examId, pageNumber);
      return NextResponse.json(detail);
    }

    const rooms = await listPublishedRooms();
    return NextResponse.json({ rooms });
  } catch (err) {
    console.error("Admin rooms error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load room details.",
      },
      { status: 500 }
    );
  }
}
