import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getLookupAnalyticsReport } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const report = await getLookupAnalyticsReport();
    return NextResponse.json(report);
  } catch (err) {
    console.error("Analytics report error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to load lookup analytics.",
      },
      { status: 500 }
    );
  }
}
