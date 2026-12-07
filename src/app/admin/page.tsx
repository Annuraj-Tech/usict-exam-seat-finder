import React from "react";
import { getAdminPasswordConfig, isAdminAuthenticated } from "@/lib/auth";
import { getDatabaseSummary, getReleaseWindowMode } from "@/lib/storage";
import type { ReleaseWindowMode } from "@/lib/types";
import { AdminDashboardClient, type AdminSummary } from "@/components/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { password, isDevFallback } = getAdminPasswordConfig();
  const authenticated = await isAdminAuthenticated();

  let summary: AdminSummary | null = null;
  let releaseWindowMode: ReleaseWindowMode = "30m";
  let summaryError: string | null = null;

  if (authenticated) {
    try {
      [summary, releaseWindowMode] = await Promise.all([
        getDatabaseSummary(),
        getReleaseWindowMode(),
      ]);
    } catch (err) {
      summaryError =
        err instanceof Error ? err.message : "Failed to load database summary.";
    }
  }

  return (
    <AdminDashboardClient
      initialAuthenticated={authenticated}
      initialPasswordConfigured={password !== null}
      initialIsDevFallback={isDevFallback}
      initialSummary={summary}
      initialReleaseWindowMode={releaseWindowMode}
      initialSummaryError={summaryError}
    />
  );
}
