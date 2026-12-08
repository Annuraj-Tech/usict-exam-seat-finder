import { after, NextRequest, NextResponse } from "next/server";
import {
  buildLookupAnalyticsDetails,
  findSeats,
  getExamNotice,
  getPortalAvailability,
  recordSeatLookup,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

const SEARCH_CACHE_CONTROL = "public, s-maxage=15, stale-while-revalidate=30";

export async function GET(req: NextRequest) {
  try {
    const [availability, examNotice] = await Promise.all([
      getPortalAvailability(),
      getExamNotice(),
    ]);

    if (availability.disabled) {
      return NextResponse.json(
        {
          portalDisabled: true,
          message: availability.message,
          error: availability.message,
          examNotice,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawQuery = req.nextUrl.searchParams.get("q") ?? "";
    const compact = rawQuery.replace(/\s+/g, "").trim();

    if (compact.length > 0 && !/^\d{4,20}$/.test(compact)) {
      return NextResponse.json(
        { error: "Please enter a valid Enrollment Number (digits only)." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const nowMs = Date.now();
    const result = await findSeats(compact, nowMs, { skipAnalytics: true });

    if (compact.length >= 4 && /^\d{4,20}$/.test(compact)) {
      const analyticsDetails = buildLookupAnalyticsDetails(
        compact,
        result.results
      );
      try {
        after(async () => {
          try {
            await recordSeatLookup(analyticsDetails, nowMs);
          } catch {
            // Non-blocking analytics: never fail or slow down student lookups
          }
        });
      } catch {
        // Fallback if invoked outside Next.js request context
        try {
          void recordSeatLookup(analyticsDetails, nowMs).catch(() => {});
        } catch {
          // Non-blocking analytics
        }
      }
    }

    return NextResponse.json(
      { ...result, examNotice },
      {
        headers: {
          "Cache-Control": SEARCH_CACHE_CONTROL,
        },
      }
    );
  } catch (err) {
    console.error("Search error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to search seating records.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
