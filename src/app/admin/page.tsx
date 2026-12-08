import React from "react";
import { getAuthConfigStatus, isAdminAuthenticated } from "@/lib/auth";
import {
  DEFAULT_PORTAL_DISABLED_MESSAGE,
  getDatabaseSummary,
  getExamNotice,
  getPortalAvailability,
  getReleaseWindowMode,
} from "@/lib/storage";
import type { ExamNotice, PortalAvailability, ReleaseWindowMode } from "@/lib/types";
import { AdminDashboardClient, type AdminSummary } from "@/components/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const [{ passwordConfigured }, authenticated] =
    await Promise.all([getAuthConfigStatus(), isAdminAuthenticated()]);

  let summary: AdminSummary | null = null;
  let releaseWindowMode: ReleaseWindowMode = "30m";
  let portalAvailability: PortalAvailability = {
    disabled: false,
    message: DEFAULT_PORTAL_DISABLED_MESSAGE,
  };
  let examNotice: ExamNotice = {
    active: false,
    message: "",
    updatedAt: null,
  };
  let summaryError: string | null = null;

  if (authenticated) {
    try {
      [summary, releaseWindowMode, portalAvailability, examNotice] =
        await Promise.all([
          getDatabaseSummary(),
          getReleaseWindowMode(),
          getPortalAvailability(),
          getExamNotice(),
        ]);
    } catch (err) {
      summaryError =
        err instanceof Error
          ? err.message
          : "Failed to load examination schedule summary.";
    }
  }

  return (
    <AdminDashboardClient
      initialAuthenticated={authenticated}
      initialPasswordConfigured={passwordConfigured}
      initialSummary={summary}
      initialReleaseWindowMode={releaseWindowMode}
      initialPortalAvailability={portalAvailability}
      initialExamNotice={examNotice}
      initialSummaryError={summaryError}
    />
  );
}
