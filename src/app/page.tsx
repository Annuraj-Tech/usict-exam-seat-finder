import React from "react";
import {
  DEFAULT_PORTAL_DISABLED_MESSAGE,
  findSeats,
  getExamNotice,
  getPortalAvailability,
} from "@/lib/storage";
import type { ExamNotice, ReleaseWindowMode, StudentExamResult } from "@/lib/types";
import { StudentLookupClient } from "@/components/StudentLookupClient";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ roll?: string; q?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const rawQuery = (params?.roll ?? params?.q ?? "").trim();
  const compactQuery = rawQuery.replace(/\s+/g, "");
  const isInvalidQuery =
    compactQuery.length > 0 && !/^\d{4,20}$/.test(compactQuery);
  const lookupQuery = isInvalidQuery ? "" : compactQuery;

  let portalAvailability = {
    disabled: false,
    message: DEFAULT_PORTAL_DISABLED_MESSAGE,
  };
  let examNotice: ExamNotice = {
    active: false,
    message: "",
    updatedAt: null,
  };

  let initialData = {
    results: [] as StudentExamResult[],
    expiredCount: 0,
    releaseWindowMode: "30m" as ReleaseWindowMode,
    serverNowMs: Date.now(),
    exact: false,
    suggestions: [] as string[],
    totalStoredStudents: 0,
    activeShiftCount: 0,
    examTitles: [] as string[],
  };

  try {
    [portalAvailability, examNotice] = await Promise.all([
      getPortalAvailability(),
      getExamNotice(),
    ]);
    if (!portalAvailability.disabled) {
      const res = await findSeats(lookupQuery);
      initialData = {
        results: res.results,
        expiredCount: res.expiredCount,
        releaseWindowMode: res.releaseWindowMode,
        serverNowMs: res.serverNowMs,
        exact: res.exact,
        suggestions: res.suggestions,
        totalStoredStudents: res.totalStoredStudents,
        activeShiftCount: res.activeShiftCount,
        examTitles: res.examTitles,
      };
    }
  } catch {
    // Graceful empty state if DB is temporarily unreachable
  }

  return (
    <StudentLookupClient
      initialPortalDisabled={portalAvailability.disabled}
      initialPortalDisabledMessage={portalAvailability.message}
      initialExamNotice={examNotice}
      initialTotalStudents={initialData.totalStoredStudents}
      initialShiftCount={initialData.activeShiftCount}
      initialExamTitles={initialData.examTitles}
      initialReleaseWindowMode={initialData.releaseWindowMode}
      initialServerNowMs={initialData.serverNowMs}
      initialQuery={rawQuery}
      initialResults={initialData.results}
      initialExpiredCount={initialData.expiredCount}
      initialExact={initialData.exact}
      initialSuggestions={initialData.suggestions}
      initialError={
        isInvalidQuery ? "Please enter a valid Enrollment Number." : null
      }
    />
  );
}
