import { NextRequest, NextResponse } from "next/server";
import { findSeats } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const query = req.nextUrl.searchParams.get("q") ?? "";
    const result = await findSeats(query);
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
