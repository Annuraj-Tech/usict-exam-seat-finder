import { NextRequest, NextResponse } from "next/server";
import { findSeats } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const rawQuery = req.nextUrl.searchParams.get("q") ?? "";
    const compact = rawQuery.replace(/\s+/g, "").trim();

    if (compact.length > 0 && !/^\d{4,20}$/.test(compact)) {
      return NextResponse.json(
        { error: "Please enter a valid Enrollment Number (digits only)." },
        { status: 400 }
      );
    }

    const result = await findSeats(compact);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Search error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to search seating records.",
      },
      { status: 500 }
    );
  }
}
