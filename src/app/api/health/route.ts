import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const health = await checkDatabaseHealth();
    if (!health.ok) {
      return NextResponse.json(
        {
          status: "unconfigured",
          backend: health.backend,
          timestamp: new Date().toISOString(),
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      status: "ok",
      backend: health.backend,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Health check error:", err);
    return NextResponse.json(
      {
        status: "error",
        error: err instanceof Error ? err.message : "Database ping failed.",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
