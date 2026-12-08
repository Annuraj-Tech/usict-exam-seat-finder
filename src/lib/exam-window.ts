import type {
  AdjacentSeatInfo,
  ReleaseWindowMode,
  RoomLayout,
  SeatEntry,
  StudentExamResult,
} from "./types";

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

export function getUnlockMinutesForMode(mode: ReleaseWindowMode): number {
  if (mode === "90m") return 90;
  if (mode === "30m") return 30;
  return 0;
}

/**
 * Parses a date string ("25.11.2026", "25/11/2026", "2026-11-25") into { year, month, day }.
 */
export function parseIstDateParts(
  dateStr: string
): { year: number; month: number; day: number } | null {
  const trimmed = (dateStr ?? "").trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  const dmyMatch = trimmed.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const yearRaw = dmyMatch[3];
    const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  return null;
}

function to24Hour(hour: number, minute: number, ampmRaw?: string): { hour: number; minute: number } {
  const ampm = (ampmRaw ?? "").replace(/\./g, "").toUpperCase();
  let h = hour;
  if (ampm === "PM" && h < 12) h += 12;
  if (ampm === "AM" && h === 12) h = 0;
  return { hour: h, minute };
}

/**
 * Parses an exam time range like "01:30 P.M. – 2:30 P.M." or "10:00 AM - 11:30 AM"
 * into start and end UTC timestamps interpreted in Asia/Kolkata (UTC+05:30).
 */
export function parseIstExamWindow(
  dateStr: string,
  timeStr: string
): { startMs: number; endMs: number } | null {
  const dateParts = parseIstDateParts(dateStr);
  if (!dateParts) return null;

  const cleanedTime = (timeStr ?? "").replace(/\s+/g, " ").trim();
  const timeMatches = Array.from(
    cleanedTime.matchAll(/(\d{1,2})\s*:\s*(\d{2})\s*([AP]\.?M\.?)?/gi)
  );
  if (timeMatches.length === 0) return null;

  const startMatch = timeMatches[0];
  const endMatch = timeMatches[1] ?? null;

  const startAmPm = startMatch[3] || endMatch?.[3] || "";
  const endAmPm = endMatch?.[3] || startMatch[3] || "";

  const startClock = to24Hour(Number(startMatch[1]), Number(startMatch[2]), startAmPm);
  const startMs =
    Date.UTC(
      dateParts.year,
      dateParts.month - 1,
      dateParts.day,
      startClock.hour,
      startClock.minute
    ) - IST_OFFSET_MS;

  let endMs: number;
  if (endMatch) {
    const endClock = to24Hour(Number(endMatch[1]), Number(endMatch[2]), endAmPm);
    endMs =
      Date.UTC(
        dateParts.year,
        dateParts.month - 1,
        dateParts.day,
        endClock.hour,
        endClock.minute
      ) - IST_OFFSET_MS;

    // Handle cases like "11:30 - 1:30 PM" where start inherited PM or crossed noon
    if (endMs <= startMs && !startMatch[3] && endAmPm.toUpperCase().includes("P")) {
      const amStart = to24Hour(Number(startMatch[1]), Number(startMatch[2]), "AM");
      const altStartMs =
        Date.UTC(
          dateParts.year,
          dateParts.month - 1,
          dateParts.day,
          amStart.hour,
          amStart.minute
        ) - IST_OFFSET_MS;
      if (altStartMs < endMs) {
        return { startMs: altStartMs, endMs };
      }
    }
    if (endMs <= startMs) {
      endMs = startMs + 60 * 60 * 1000;
    }
  } else {
    endMs = startMs + 60 * 60 * 1000;
  }

  return { startMs, endMs };
}

export function evaluateSeatsAgainstWindow(
  entries: Array<{
    seat: SeatEntry;
    room: RoomLayout | null;
    adjacentSeats?: AdjacentSeatInfo[];
  }>,
  mode: ReleaseWindowMode,
  nowMs = Date.now()
): {
  results: StudentExamResult[];
  expiredCount: number;
} {
  if (mode === "always") {
    return {
      results: entries.map(({ seat, room, adjacentSeats }) => {
        const win = parseIstExamWindow(seat.date, seat.time);
        return {
          status: "unlocked",
          seat,
          room,
          adjacentSeats,
          startTimestampMs: win?.startMs ?? null,
          endTimestampMs: win?.endMs ?? null,
          unlockTimestampMs: win?.startMs ?? null,
        };
      }),
      expiredCount: 0,
    };
  }

  const unlockMinutes = getUnlockMinutesForMode(mode);
  const unlockLeadMs = unlockMinutes * 60 * 1000;
  const results: StudentExamResult[] = [];
  let expiredCount = 0;

  for (const { seat, room, adjacentSeats } of entries) {
    const win = parseIstExamWindow(seat.date, seat.time);

    // If a date/time could not be parsed, keep accessible rather than locking out indefinitely
    if (!win) {
      results.push({
        status: "unlocked",
        seat,
        room,
        adjacentSeats,
        startTimestampMs: null,
        endTimestampMs: null,
        unlockTimestampMs: null,
      });
      continue;
    }

    if (nowMs > win.endMs) {
      expiredCount++;
      continue;
    }

    const unlockMs = win.startMs - unlockLeadMs;
    if (nowMs < unlockMs) {
      // Strictly strip room, row, column, desk, branch, and classroom map!
      results.push({
        status: "locked",
        examId: seat.examId,
        examTitle: seat.examTitle,
        displayValue: seat.displayValue,
        isName: seat.isName,
        courseSummary: seat.courseSummary,
        date: seat.date,
        time: seat.time,
        startTimestampMs: win.startMs,
        endTimestampMs: win.endMs,
        unlockTimestampMs: unlockMs,
        unlockBeforeMinutes: unlockMinutes,
      });
    } else {
      results.push({
        status: "unlocked",
        seat,
        room,
        adjacentSeats,
        startTimestampMs: win.startMs,
        endTimestampMs: win.endMs,
        unlockTimestampMs: unlockMs,
      });
    }
  }

  return { results, expiredCount };
}

export function getIstDateKey(ms = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function formatIstClock(ms = Date.now()): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(new Date(ms));
}
