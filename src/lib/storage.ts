import fs from "node:fs";
import path from "node:path";
import { Redis } from "@upstash/redis";
import { Pool } from "pg";
import type {
  AdjacentSeatInfo,
  ExamNotice,
  LookupAnalyticsReport,
  LookupLogEntry,
  LookupStatus,
  ParsedSeatingData,
  PortalAvailability,
  ReleaseWindowMode,
  RoomLayout,
  SeatEntry,
  SeatingDatabaseState,
  StudentExamResult,
  UnlockedExamMatch,
} from "./types";
import { evaluateSeatsAgainstWindow, formatIstClock, getIstDateKey } from "./exam-window";

const REDIS_KEY = "exam_seat_finder:state:v1";
const REDIS_SETTINGS_KEY = "exam_seat_finder:settings:v1";
const REDIS_ADMIN_SETTINGS_KEY = "exam_seat_finder:admin_settings:v1";
const REDIS_ANALYTICS_KEY = "exam_seat_finder:analytics:v1";
const REDIS_LOGS_KEY = "exam_seat_finder:lookup_logs:v1";
const LOCAL_DB_PATH = path.join(process.cwd(), ".data", "seating-db.json");
const LOCAL_SETTINGS_PATH = path.join(process.cwd(), ".data", "seating-settings.json");
const LOCAL_ADMIN_SETTINGS_PATH = path.join(process.cwd(), ".data", "admin-settings.json");
const LOCAL_ANALYTICS_PATH = path.join(process.cwd(), ".data", "seating-analytics.json");

export const DEFAULT_PORTAL_DISABLED_MESSAGE =
  "The Examination Seating Allocation System is currently offline for schedule updates. Please check back shortly.";

export type StorageBackend = "postgres" | "redis" | "local-dev-json" | "unconfigured";

const globalForPg = globalThis as typeof globalThis & {
  __examSeatPgPool?: Pool;
  __examSeatPgSchemaReady?: boolean;
  __examSeatPgSchemaPromise?: Promise<void> | null;
};

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
}

export function getStorageBackendName(): StorageBackend {
  if (process.env.DATABASE_URL?.trim()) return "postgres";
  if (
    process.env.UPSTASH_REDIS_REST_URL?.trim() &&
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  ) {
    return "redis";
  }
  if (!isProductionEnv()) return "local-dev-json";
  return "unconfigured";
}

function assertConfiguredBackend(): Exclude<StorageBackend, "unconfigured"> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    throw new Error(
      "Persistent database not configured for production. Set DATABASE_URL (Supabase PostgreSQL) or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN in Vercel Environment Variables."
    );
  }
  return backend;
}

function getPgPool(): Pool {
  if (!globalForPg.__examSeatPgPool) {
    const connStr = process.env.DATABASE_URL!.trim();
    const isLocal =
      connStr.includes("localhost") || connStr.includes("127.0.0.1");
    const pool = new Pool({
      connectionString: connStr,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 10000,
    });
    pool.on("error", (err) => {
      console.error("PostgreSQL pool idle client error:", err);
    });
    globalForPg.__examSeatPgPool = pool;
  }
  return globalForPg.__examSeatPgPool;
}

async function ensurePgSchema(): Promise<Pool> {
  const pool = getPgPool();
  if (globalForPg.__examSeatPgSchemaReady) return pool;

  if (!globalForPg.__examSeatPgSchemaPromise) {
    globalForPg.__examSeatPgSchemaPromise = pool
      .query(`
    CREATE TABLE IF NOT EXISTS seating_datasets (
      exam_id TEXT PRIMARY KEY,
      exam_title TEXT NOT NULL,
      date TEXT NOT NULL DEFAULT '',
      time TEXT NOT NULL DEFAULT '',
      uploaded_at TEXT NOT NULL,
      source_filename TEXT NOT NULL,
      total_pages INTEGER NOT NULL,
      total_students INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seating_rooms (
      exam_id TEXT NOT NULL,
      page_number INTEGER NOT NULL,
      room_number TEXT NOT NULL,
      payload JSONB NOT NULL,
      PRIMARY KEY (exam_id, page_number)
    );

    CREATE TABLE IF NOT EXISTS seating_seats (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      display_value TEXT NOT NULL,
      search_key TEXT NOT NULL,
      is_name BOOLEAN NOT NULL DEFAULT FALSE,
      room_number TEXT NOT NULL,
      payload JSONB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seating_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS seating_analytics (
      date_key TEXT PRIMARY KEY,
      lookup_count BIGINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS seating_lookup_logs (
      id TEXT PRIMARY KEY,
      date_key TEXT NOT NULL,
      timestamp_ms BIGINT NOT NULL,
      enrollment_number TEXT NOT NULL,
      room_number TEXT NOT NULL DEFAULT '',
      course_summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_seating_lookup_logs_date_ts
      ON seating_lookup_logs (date_key, timestamp_ms DESC);

    CREATE INDEX IF NOT EXISTS idx_seating_seats_search_key
      ON seating_seats (search_key);

    CREATE INDEX IF NOT EXISTS idx_seating_seats_exam_id
      ON seating_seats (exam_id);
  `)
      .then(() => {
        globalForPg.__examSeatPgSchemaReady = true;
      })
      .catch((err) => {
        globalForPg.__examSeatPgSchemaPromise = null;
        throw err;
      });
  }

  await globalForPg.__examSeatPgSchemaPromise;
  return pool;
}

function getRedisClient(): Redis {
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!.trim(),
    token: process.env.UPSTASH_REDIS_REST_TOKEN!.trim(),
  });
}

function emptyState(): SeatingDatabaseState {
  return {
    updatedAt: new Date().toISOString(),
    datasets: [],
    rooms: [],
    seats: [],
  };
}

function readLocalState(): SeatingDatabaseState {
  if (!fs.existsSync(LOCAL_DB_PATH)) return emptyState();
  try {
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf-8");
    return JSON.parse(raw) as SeatingDatabaseState;
  } catch {
    return emptyState();
  }
}

function writeLocalState(state: SeatingDatabaseState): void {
  const dir = path.dirname(LOCAL_DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(state), "utf-8");
}

function buildDatasetRecord(parsed: ParsedSeatingData) {
  const firstRoom = parsed.rooms[0];
  return {
    examId: parsed.examId,
    examTitle: parsed.examTitle,
    date: firstRoom?.date || "",
    time: firstRoom?.time || "",
    uploadedAt: parsed.uploadedAt,
    sourceFilename: parsed.sourceFilename,
    totalPages: parsed.totalPages,
    totalStudents: parsed.totalStudents,
  };
}

function parseScheduleTimestamp(dateStr: string, timeStr: string): number {
  let year = 2000;
  let month = 1;
  let day = 1;
  const isoMatch = dateStr.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  const dmyMatch = dateStr.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = dmyMatch[3].length === 2 ? 2000 + Number(dmyMatch[3]) : Number(dmyMatch[3]);
  }

  let minutes = 0;
  const tm = timeStr.match(/(\d{1,2}):(\d{2})\s*([AP]\.?M\.?)?/i);
  if (tm) {
    let hour = Number(tm[1]);
    const min = Number(tm[2]);
    const ampm = (tm[3] ?? "").replace(/\./g, "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    minutes = hour * 60 + min;
  }

  return Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
}

function sortSeatMatchesBySchedule(
  matches: Array<{ seat: SeatEntry; room: RoomLayout | null }>
): Array<{ seat: SeatEntry; room: RoomLayout | null }> {
  return [...matches].sort((a, b) => {
    const ta = parseScheduleTimestamp(a.seat.date, a.seat.time);
    const tb = parseScheduleTimestamp(b.seat.date, b.seat.time);
    if (ta !== tb) return ta - tb;
    const roomCmp = a.seat.roomNumber.localeCompare(b.seat.roomNumber);
    if (roomCmp !== 0) return roomCmp;
    return a.seat.displayValue.localeCompare(b.seat.displayValue);
  });
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > 3) return 4;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function findTypoSuggestions(
  normalizedQuery: string,
  candidates: Array<{ displayValue: string; searchKey: string; isName: boolean }>
): string[] {
  const compact = normalizedQuery.replace(/\s+/g, "");
  if (!compact || compact.length < 4 || !/^\d+$/.test(compact)) return [];

  const scored: Array<{ displayValue: string; score: number }> = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    if (c.isName || seen.has(c.displayValue)) continue;

    const dist = levenshteinDistance(compact, c.searchKey);
    if (dist <= 1) {
      seen.add(c.displayValue);
      scored.push({ displayValue: c.displayValue, score: dist });
      continue;
    }
    if (compact.length >= 6) {
      const prefixLen = Math.max(5, compact.length - 2);
      if (
        c.searchKey.startsWith(compact.slice(0, prefixLen)) &&
        Math.abs(c.searchKey.length - compact.length) <= 1
      ) {
        seen.add(c.displayValue);
        scored.push({ displayValue: c.displayValue, score: dist + 0.5 });
      }
    }
  }

  scored.sort(
    (a, b) => a.score - b.score || a.displayValue.localeCompare(b.displayValue)
  );
  return scored.slice(0, 5).map((s) => s.displayValue);
}

function computeAdjacentSeatsForSeat(
  targetSeat: SeatEntry,
  targetRoom: RoomLayout | null,
  candidateSeats: SeatEntry[]
): AdjacentSeatInfo[] {
  const sameRowLayout = targetRoom?.rows.find(
    (r) => r.rowIndex === targetSeat.rowIndex
  );
  const subCols = sameRowLayout?.subColumns ?? [];

  if (subCols.length <= 1) {
    return [
      {
        side: targetSeat.subColumnIndex === 0 ? "Right" : "Left",
        columnPosition: "",
        branch: "",
        enrollmentNumber: null,
        displayValue: "",
        vacant: true,
      },
    ];
  }

  const neighborIndexes: number[] = [];
  if (targetSeat.subColumnIndex > 0) {
    neighborIndexes.push(targetSeat.subColumnIndex - 1);
  }
  if (targetSeat.subColumnIndex < subCols.length - 1) {
    neighborIndexes.push(targetSeat.subColumnIndex + 1);
  }

  return neighborIndexes.map((neighborIdx) => {
    const subCol = subCols.find((sc) => sc.subColumnIndex === neighborIdx);
    const partner = candidateSeats.find(
      (s) =>
        s.examId === targetSeat.examId &&
        s.pageNumber === targetSeat.pageNumber &&
        s.rowIndex === targetSeat.rowIndex &&
        s.subColumnIndex === neighborIdx &&
        s.deskNumber === targetSeat.deskNumber
    );
    const side: "Left" | "Right" =
      neighborIdx < targetSeat.subColumnIndex ? "Left" : "Right";

    if (!partner) {
      return {
        side,
        columnPosition: subCol?.columnPosition ?? side,
        branch: subCol?.branch ?? "",
        enrollmentNumber: null,
        displayValue: "",
        vacant: true,
      };
    }

    return {
      side,
      columnPosition: partner.columnPosition || subCol?.columnPosition || side,
      branch: partner.branch || subCol?.branch || "",
      enrollmentNumber: partner.enrollmentNumber,
      displayValue: partner.displayValue,
      vacant: false,
    };
  });
}

function matchSeatsInMemory(
  query: string,
  seats: SeatEntry[],
  rooms: RoomLayout[]
): {
  matches: Array<{ seat: SeatEntry; room: RoomLayout | null }>;
  exact: boolean;
  suggestions: string[];
} {
  const compact = query.replace(/\s+/g, "").trim();
  if (!compact || !/^\d+$/.test(compact)) {
    return { matches: [], exact: false, suggestions: [] };
  }

  const roomMap = new Map<string, RoomLayout>();
  for (const r of rooms) {
    roomMap.set(`${r.examId}:${r.pageNumber}`, r);
  }

  const attachRoom = (seat: SeatEntry) => ({
    seat,
    room: roomMap.get(`${seat.examId}:${seat.pageNumber}`) ?? null,
  });

  const numericSeats = seats.filter((s) => !s.isName);

  // 1. Exact enrollment number match
  const exactMatches = numericSeats.filter((s) => s.searchKey === compact);
  if (exactMatches.length > 0) {
    return {
      matches: sortSeatMatchesBySchedule(exactMatches.map(attachRoom)).slice(0, 50),
      exact: true,
      suggestions: [],
    };
  }

  // 2. Partial numeric match (only for >= 5 digits)
  if (compact.length >= 5) {
    const partialMatches = numericSeats.filter((s) =>
      s.searchKey.includes(compact)
    );
    if (partialMatches.length > 0) {
      const attached = sortSeatMatchesBySchedule(partialMatches.map(attachRoom));
      return {
        matches: attached.slice(0, 20),
        exact: false,
        suggestions: [],
      };
    }
  }

  // 3. 1-digit typo / prefix fallback suggestions
  const suggestions = findTypoSuggestions(compact, numericSeats);
  return {
    matches: [],
    exact: false,
    suggestions,
  };
}

export async function getLookupsTodayCount(
  nowMs = Date.now()
): Promise<number> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return 0;

  const dateKey = getIstDateKey(nowMs);

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT lookup_count FROM seating_analytics WHERE date_key = $1`,
      [dateKey]
    );
    return Number(res.rows[0]?.lookup_count ?? 0);
  }

  if (backend === "redis") {
    const val = await getRedisClient().hget<number | string>(
      REDIS_ANALYTICS_KEY,
      dateKey
    );
    return Number(val ?? 0);
  }

  if (!fs.existsSync(LOCAL_ANALYTICS_PATH)) return 0;
  try {
    const parsed = JSON.parse(
      fs.readFileSync(LOCAL_ANALYTICS_PATH, "utf-8")
    ) as { counts?: Record<string, number> };
    return Number(parsed.counts?.[dateKey] ?? 0);
  } catch {
    return 0;
  }
}

export async function recordSeatLookup(
  details: {
    enrollmentNumber: string;
    roomNumber: string;
    courseSummary: string;
    status: LookupStatus;
  },
  nowMs = Date.now()
): Promise<void> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return;

  const dateKey = getIstDateKey(nowMs);
  const logEntry: LookupLogEntry = {
    id: `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    dateKey,
    timestampMs: nowMs,
    istTimeLabel: formatIstClock(nowMs),
    enrollmentNumber: details.enrollmentNumber,
    roomNumber: details.roomNumber,
    courseSummary: details.courseSummary,
    status: details.status,
  };

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await Promise.all([
      pool.query(
        `INSERT INTO seating_analytics (date_key, lookup_count, updated_at)
         VALUES ($1, 1, NOW())
         ON CONFLICT (date_key)
         DO UPDATE SET lookup_count = seating_analytics.lookup_count + 1, updated_at = NOW()`,
        [dateKey]
      ),
      pool.query(
        `INSERT INTO seating_lookup_logs (id, date_key, timestamp_ms, enrollment_number, room_number, course_summary, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          logEntry.id,
          logEntry.dateKey,
          logEntry.timestampMs,
          logEntry.enrollmentNumber,
          logEntry.roomNumber,
          logEntry.courseSummary,
          logEntry.status,
        ]
      ),
    ]);
    return;
  }

  if (backend === "redis") {
    const redis = getRedisClient();
    await redis.hincrby(REDIS_ANALYTICS_KEY, dateKey, 1);
    const prevLogs = (await redis.get<LookupLogEntry[]>(REDIS_LOGS_KEY)) ?? [];
    const nextLogs = [logEntry, ...prevLogs].slice(0, 200);
    await redis.set(REDIS_LOGS_KEY, nextLogs);
    return;
  }

  const dir = path.dirname(LOCAL_ANALYTICS_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  let counts: Record<string, number> = {};
  let logs: LookupLogEntry[] = [];
  if (fs.existsSync(LOCAL_ANALYTICS_PATH)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(LOCAL_ANALYTICS_PATH, "utf-8")
      ) as { counts?: Record<string, number>; logs?: LookupLogEntry[] };
      counts = parsed.counts ?? {};
      logs = Array.isArray(parsed.logs) ? parsed.logs : [];
    } catch {
      counts = {};
      logs = [];
    }
  }
  counts[dateKey] = Number(counts[dateKey] ?? 0) + 1;
  logs = [logEntry, ...logs].slice(0, 200);
  fs.writeFileSync(
    LOCAL_ANALYTICS_PATH,
    JSON.stringify({ counts, logs }),
    "utf-8"
  );
}

function getLast7IstDateKeys(nowMs = Date.now()): Array<{ dateKey: string; label: string }> {
  const days: Array<{ dateKey: string; label: string }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const ts = nowMs - offset * 24 * 60 * 60 * 1000;
    const dateKey = getIstDateKey(ts);
    const label = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
    }).format(new Date(ts));
    days.push({ dateKey, label });
  }
  return days;
}

function aggregateTopItems(values: string[], limit = 5): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const clean = raw.trim();
    if (!clean) continue;
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export async function getLookupAnalyticsReport(
  nowMs = Date.now()
): Promise<LookupAnalyticsReport> {
  const days = getLast7IstDateKeys(nowMs);
  const todayKey = days[days.length - 1].dateKey;
  const backend = getStorageBackendName();

  if (backend === "unconfigured") {
    return {
      dailyBreakdown: days.map((d) => ({ ...d, count: 0 })),
      topRoomsToday: [],
      topCoursesToday: [],
      recentLogs: [],
    };
  }

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const dateKeys = days.map((d) => d.dateKey);
    const [dailyRes, todayLogsRes, recentRes] = await Promise.all([
      pool.query(
        `SELECT date_key, lookup_count FROM seating_analytics WHERE date_key = ANY($1::text[])`,
        [dateKeys]
      ),
      pool.query(
        `SELECT room_number, course_summary, status FROM seating_lookup_logs WHERE date_key = $1 ORDER BY timestamp_ms DESC LIMIT 1000`,
        [todayKey]
      ),
      pool.query(
        `SELECT id, date_key, timestamp_ms, enrollment_number, room_number, course_summary, status
         FROM seating_lookup_logs
         ORDER BY timestamp_ms DESC
         LIMIT 30`
      ),
    ]);

    const countMap = new Map<string, number>();
    for (const row of dailyRes.rows) {
      countMap.set(String(row.date_key), Number(row.lookup_count));
    }

    const topRoomsToday = aggregateTopItems(
      todayLogsRes.rows
        .filter((r) => r.status === "Unlocked")
        .map((r) => String(r.room_number ?? ""))
    );
    const topCoursesToday = aggregateTopItems(
      todayLogsRes.rows.map((r) => String(r.course_summary ?? ""))
    );

    const recentLogs: LookupLogEntry[] = recentRes.rows.map((r) => {
      const ts = Number(r.timestamp_ms);
      return {
        id: String(r.id),
        dateKey: String(r.date_key),
        timestampMs: ts,
        istTimeLabel: formatIstClock(ts),
        enrollmentNumber: String(r.enrollment_number),
        roomNumber: String(r.room_number ?? ""),
        courseSummary: String(r.course_summary ?? ""),
        status: r.status as LookupStatus,
      };
    });

    return {
      dailyBreakdown: days.map((d) => ({
        ...d,
        count: countMap.get(d.dateKey) ?? 0,
      })),
      topRoomsToday,
      topCoursesToday,
      recentLogs,
    };
  }

  let counts: Record<string, number> = {};
  let logs: LookupLogEntry[] = [];

  if (backend === "redis") {
    const redis = getRedisClient();
    const [rawCounts, rawLogs] = await Promise.all([
      redis.hgetall<Record<string, number | string>>(REDIS_ANALYTICS_KEY),
      redis.get<LookupLogEntry[]>(REDIS_LOGS_KEY),
    ]);
    if (rawCounts) {
      for (const [k, v] of Object.entries(rawCounts)) {
        counts[k] = Number(v ?? 0);
      }
    }
    logs = Array.isArray(rawLogs) ? rawLogs : [];
  } else if (fs.existsSync(LOCAL_ANALYTICS_PATH)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(LOCAL_ANALYTICS_PATH, "utf-8")
      ) as { counts?: Record<string, number>; logs?: LookupLogEntry[] };
      counts = parsed.counts ?? {};
      logs = Array.isArray(parsed.logs) ? parsed.logs : [];
    } catch {
      counts = {};
      logs = [];
    }
  }

  const todayLogs = logs.filter((l) => l.dateKey === todayKey);
  return {
    dailyBreakdown: days.map((d) => ({
      ...d,
      count: Number(counts[d.dateKey] ?? 0),
    })),
    topRoomsToday: aggregateTopItems(
      todayLogs.filter((l) => l.status === "Unlocked").map((l) => l.roomNumber)
    ),
    topCoursesToday: aggregateTopItems(todayLogs.map((l) => l.courseSummary)),
    recentLogs: logs.slice(0, 30),
  };
}

export async function getDatabaseSummary() {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    return {
      backend,
      updatedAt: null as string | null,
      datasets: [] as SeatingDatabaseState["datasets"],
      totalRooms: 0,
      totalStudents: 0,
      lookupsToday: 0,
    };
  }

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const [dsRes, roomCountRes, seatCountRes, lookupsToday] = await Promise.all([
      pool.query(
        `SELECT exam_id, exam_title, date, time, uploaded_at, source_filename, total_pages, total_students
         FROM seating_datasets
         ORDER BY uploaded_at DESC`
      ),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM seating_rooms`),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM seating_seats`),
      getLookupsTodayCount(),
    ]);

    const datasets = dsRes.rows.map((r) => ({
      examId: r.exam_id as string,
      examTitle: r.exam_title as string,
      date: r.date as string,
      time: r.time as string,
      uploadedAt: r.uploaded_at as string,
      sourceFilename: r.source_filename as string,
      totalPages: Number(r.total_pages),
      totalStudents: Number(r.total_students),
    }));

    return {
      backend,
      updatedAt: datasets[0]?.uploadedAt ?? null,
      datasets,
      totalRooms: Number(roomCountRes.rows[0]?.cnt ?? 0),
      totalStudents: Number(seatCountRes.rows[0]?.cnt ?? 0),
      lookupsToday,
    };
  }

  const state =
    backend === "redis"
      ? ((await getRedisClient().get<SeatingDatabaseState>(REDIS_KEY)) ?? emptyState())
      : readLocalState();
  const lookupsToday = await getLookupsTodayCount();

  return {
    backend,
    updatedAt: state.datasets.length > 0 ? state.updatedAt : null,
    datasets: state.datasets,
    totalRooms: state.rooms.length,
    totalStudents: state.seats.length,
    lookupsToday,
  };
}

export async function publishSeatingData(
  parsed: ParsedSeatingData,
  mode: "replace" | "append"
): Promise<void> {
  const backend = assertConfiguredBackend();
  const datasetRecord = buildDatasetRecord(parsed);

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (mode === "replace") {
        await client.query("TRUNCATE TABLE seating_seats, seating_rooms, seating_datasets");
      }

      await client.query(
        `INSERT INTO seating_datasets (exam_id, exam_title, date, time, uploaded_at, source_filename, total_pages, total_students)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          datasetRecord.examId,
          datasetRecord.examTitle,
          datasetRecord.date,
          datasetRecord.time,
          datasetRecord.uploadedAt,
          datasetRecord.sourceFilename,
          datasetRecord.totalPages,
          datasetRecord.totalStudents,
        ]
      );

      for (const room of parsed.rooms) {
        await client.query(
          `INSERT INTO seating_rooms (exam_id, page_number, room_number, payload)
           VALUES ($1, $2, $3, $4)`,
          [room.examId, room.pageNumber, room.roomNumber, JSON.stringify(room)]
        );
      }

      // Batch insert seats in chunks of 250
      const chunkSize = 250;
      for (let i = 0; i < parsed.seats.length; i += chunkSize) {
        const chunk = parsed.seats.slice(i, i + chunkSize);
        const values: unknown[] = [];
        const placeholders: string[] = [];
        chunk.forEach((s, idx) => {
          const base = idx * 7;
          placeholders.push(
            `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`
          );
          values.push(
            s.id,
            s.examId,
            s.displayValue,
            s.searchKey,
            s.isName,
            s.roomNumber,
            JSON.stringify(s)
          );
        });
        await client.query(
          `INSERT INTO seating_seats (id, exam_id, display_value, search_key, is_name, room_number, payload)
           VALUES ${placeholders.join(", ")}`,
          values
        );
      }

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return;
  }

  let nextState: SeatingDatabaseState;
  if (mode === "replace") {
    nextState = {
      updatedAt: new Date().toISOString(),
      datasets: [datasetRecord],
      rooms: parsed.rooms,
      seats: parsed.seats,
    };
  } else {
    const prev =
      backend === "redis"
        ? ((await getRedisClient().get<SeatingDatabaseState>(REDIS_KEY)) ?? emptyState())
        : readLocalState();
    nextState = {
      updatedAt: new Date().toISOString(),
      datasets: [datasetRecord, ...prev.datasets],
      rooms: [...prev.rooms, ...parsed.rooms],
      seats: [...prev.seats, ...parsed.seats],
    };
  }

  if (backend === "redis") {
    await getRedisClient().set(REDIS_KEY, nextState);
  } else {
    writeLocalState(nextState);
  }
}

export async function clearAllSeatingData(): Promise<void> {
  const backend = assertConfiguredBackend();

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await pool.query("TRUNCATE TABLE seating_seats, seating_rooms, seating_datasets");
    return;
  }

  if (backend === "redis") {
    await getRedisClient().del(REDIS_KEY);
    return;
  }

  if (fs.existsSync(LOCAL_DB_PATH)) {
    fs.unlinkSync(LOCAL_DB_PATH);
  }
}

export async function deleteDatasetById(examId: string): Promise<void> {
  const backend = assertConfiguredBackend();
  const cleanId = examId.trim();
  if (!cleanId) return;

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM seating_seats WHERE exam_id = $1`, [cleanId]);
      await client.query(`DELETE FROM seating_rooms WHERE exam_id = $1`, [cleanId]);
      await client.query(`DELETE FROM seating_datasets WHERE exam_id = $1`, [cleanId]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return;
  }

  const state =
    backend === "redis"
      ? ((await getRedisClient().get<SeatingDatabaseState>(REDIS_KEY)) ?? emptyState())
      : readLocalState();

  const nextState: SeatingDatabaseState = {
    updatedAt: new Date().toISOString(),
    datasets: state.datasets.filter((d) => d.examId !== cleanId),
    rooms: state.rooms.filter((r) => r.examId !== cleanId),
    seats: state.seats.filter((s) => s.examId !== cleanId),
  };

  if (backend === "redis") {
    await getRedisClient().set(REDIS_KEY, nextState);
  } else {
    writeLocalState(nextState);
  }
}

export function normalizeReleaseWindowMode(raw: unknown): ReleaseWindowMode {
  if (raw === "90m" || raw === "always" || raw === "30m") return raw;
  return "30m";
}

interface SettingsObject {
  releaseWindowMode?: string;
  portalDisabled?: boolean;
  portalDisabledMessage?: string;
}

async function readSettingsObject(): Promise<SettingsObject> {
  const backend = getStorageBackendName();
  if (backend === "redis") {
    return (await getRedisClient().get<SettingsObject>(REDIS_SETTINGS_KEY)) ?? {};
  }
  if (!fs.existsSync(LOCAL_SETTINGS_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(LOCAL_SETTINGS_PATH, "utf-8")) as SettingsObject;
  } catch {
    return {};
  }
}

async function writeSettingsObject(patch: Partial<SettingsObject>): Promise<void> {
  const backend = assertConfiguredBackend();
  const prev = await readSettingsObject();
  const next: SettingsObject = { ...prev, ...patch };
  if (backend === "redis") {
    await getRedisClient().set(REDIS_SETTINGS_KEY, next);
    return;
  }
  const dir = path.dirname(LOCAL_SETTINGS_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_SETTINGS_PATH, JSON.stringify(next), "utf-8");
}

export async function getReleaseWindowMode(): Promise<ReleaseWindowMode> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return "30m";

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT value FROM seating_settings WHERE key = 'release_window_mode'`
    );
    return normalizeReleaseWindowMode(res.rows[0]?.value);
  }

  const obj = await readSettingsObject();
  return normalizeReleaseWindowMode(obj.releaseWindowMode);
}

export async function setReleaseWindowMode(mode: ReleaseWindowMode): Promise<void> {
  const backend = assertConfiguredBackend();
  const clean = normalizeReleaseWindowMode(mode);

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO seating_settings (key, value, updated_at)
       VALUES ('release_window_mode', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [clean]
    );
    return;
  }

  await writeSettingsObject({ releaseWindowMode: clean });
}

export async function getPortalAvailability(): Promise<PortalAvailability> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    return { disabled: false, message: DEFAULT_PORTAL_DISABLED_MESSAGE };
  }

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT key, value FROM seating_settings WHERE key IN ('portal_disabled', 'portal_disabled_message')`
    );
    let disabled = false;
    let message = DEFAULT_PORTAL_DISABLED_MESSAGE;
    for (const row of res.rows) {
      if (row.key === "portal_disabled") disabled = row.value === "true";
      if (row.key === "portal_disabled_message" && String(row.value).trim()) {
        message = String(row.value).trim();
      }
    }
    return { disabled, message };
  }

  const obj = await readSettingsObject();
  return {
    disabled: Boolean(obj.portalDisabled),
    message: obj.portalDisabledMessage?.trim() || DEFAULT_PORTAL_DISABLED_MESSAGE,
  };
}

export async function setPortalAvailability(
  next: PortalAvailability
): Promise<PortalAvailability> {
  const backend = assertConfiguredBackend();
  const disabled = Boolean(next.disabled);
  const message = next.message.trim() || DEFAULT_PORTAL_DISABLED_MESSAGE;

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO seating_settings (key, value, updated_at)
       VALUES ('portal_disabled', $1, NOW()), ('portal_disabled_message', $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [disabled ? "true" : "false", message]
    );
    return { disabled, message };
  }

  await writeSettingsObject({
    portalDisabled: disabled,
    portalDisabledMessage: message,
  });
  return { disabled, message };
}

export function buildLookupAnalyticsDetails(
  enrollmentNumber: string,
  results: StudentExamResult[]
): {
  enrollmentNumber: string;
  roomNumber: string;
  courseSummary: string;
  status: LookupStatus;
} {
  const firstResult = results[0];
  const status: LookupStatus = !firstResult
    ? "Not Found"
    : firstResult.status === "unlocked"
      ? "Unlocked"
      : "Pre-Exam Locked";
  const roomNumber =
    firstResult?.status === "unlocked" ? firstResult.seat.roomNumber : "";
  const courseSummary =
    firstResult?.status === "unlocked"
      ? firstResult.seat.courseSummary
      : firstResult?.status === "locked"
        ? firstResult.courseSummary
        : "";
  return {
    enrollmentNumber,
    roomNumber,
    courseSummary,
    status,
  };
}

export async function findSeats(
  query: string,
  nowMs = Date.now(),
  options?: { skipAnalytics?: boolean }
): Promise<{
  results: StudentExamResult[];
  expiredCount: number;
  releaseWindowMode: ReleaseWindowMode;
  serverNowMs: number;
  exact: boolean;
  suggestions: string[];
  totalStoredStudents: number;
  activeShiftCount: number;
  examTitles: string[];
  backend: StorageBackend;
}> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    return {
      results: [],
      expiredCount: 0,
      releaseWindowMode: "30m",
      serverNowMs: nowMs,
      exact: false,
      suggestions: [],
      totalStoredStudents: 0,
      activeShiftCount: 0,
      examTitles: [],
      backend,
    };
  }

  const compactQuery = query.replace(/\s+/g, "").trim();
  const isValidEnrollment = /^\d+$/.test(compactQuery);

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const shouldLookupExact = Boolean(compactQuery && isValidEnrollment);

    const [releaseWindowMode, dsRes, exactRes] = await Promise.all([
      getReleaseWindowMode(),
      pool.query(
        `SELECT exam_title, total_students FROM seating_datasets ORDER BY uploaded_at DESC`
      ),
      shouldLookupExact
        ? pool.query(
            `SELECT payload FROM seating_seats WHERE is_name = FALSE AND search_key = $1 LIMIT 50`,
            [compactQuery]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const totalStoredStudents = dsRes.rows.reduce(
      (sum, r) => sum + Number(r.total_students),
      0
    );
    const activeShiftCount = dsRes.rows.length;
    const examTitles = Array.from(new Set(dsRes.rows.map((r) => String(r.exam_title))));

    if (!shouldLookupExact) {
      return {
        results: [],
        expiredCount: 0,
        releaseWindowMode,
        serverNowMs: nowMs,
        exact: false,
        suggestions: [],
        totalStoredStudents,
        activeShiftCount,
        examTitles,
        backend,
      };
    }

    const exact = exactRes.rows.length > 0;
    let seatRows = exactRes.rows;

    // 2. Partial enrollment fallback (for >= 5 digits)
    if (!exact && compactQuery.length >= 5) {
      const partialRes = await pool.query(
        `SELECT payload FROM seating_seats
         WHERE is_name = FALSE AND search_key LIKE $1
         ORDER BY (CASE WHEN search_key LIKE $2 THEN 0 ELSE 1 END), display_value ASC
         LIMIT 20`,
        [`%${compactQuery}%`, `${compactQuery}%`]
      );
      seatRows = partialRes.rows;
    }

    const matchedSeats: SeatEntry[] = seatRows.map((r) =>
      typeof r.payload === "string" ? JSON.parse(r.payload) : (r.payload as SeatEntry)
    );

    let suggestions: string[] = [];
    if (matchedSeats.length === 0 && compactQuery.length >= 4) {
      const candRes = await pool.query(
        `SELECT DISTINCT display_value, search_key, is_name FROM seating_seats WHERE is_name = FALSE LIMIT 5000`
      );
      suggestions = findTypoSuggestions(
        compactQuery,
        candRes.rows.map((r) => ({
          displayValue: String(r.display_value),
          searchKey: String(r.search_key),
          isName: Boolean(r.is_name),
        }))
      );
    }

    // Fetch matching rooms
    const roomKeys = Array.from(
      new Set(matchedSeats.map((s) => `${s.examId}:${s.pageNumber}`))
    );
    const roomMap = new Map<string, RoomLayout>();
    if (roomKeys.length > 0) {
      const roomsRes = await pool.query(
        `SELECT exam_id, page_number, payload FROM seating_rooms
         WHERE exam_id = ANY($1::text[])`,
        [Array.from(new Set(matchedSeats.map((s) => s.examId)))]
      );
      for (const r of roomsRes.rows) {
        const parsedRoom =
          typeof r.payload === "string" ? JSON.parse(r.payload) : (r.payload as RoomLayout);
        roomMap.set(`${r.exam_id}:${r.page_number}`, parsedRoom);
      }
    }

    const sortedMatches = sortSeatMatchesBySchedule(
      matchedSeats.map((seat) => ({
        seat,
        room: roomMap.get(`${seat.examId}:${seat.pageNumber}`) ?? null,
      }))
    );

    const evaluated = evaluateSeatsAgainstWindow(
      sortedMatches,
      releaseWindowMode,
      nowMs
    );

    const unlockedMatches = evaluated.results.filter(
      (r): r is UnlockedExamMatch => r.status === "unlocked"
    );
    if (unlockedMatches.length > 0) {
      const deskRes = await pool.query(
        `SELECT payload FROM seating_seats
         WHERE exam_id = ANY($1::text[])
           AND room_number = ANY($2::text[])
           AND (payload->>'deskNumber')::int = ANY($3::int[])`,
        [
          Array.from(new Set(unlockedMatches.map((m) => m.seat.examId))),
          Array.from(new Set(unlockedMatches.map((m) => m.seat.roomNumber))),
          Array.from(new Set(unlockedMatches.map((m) => m.seat.deskNumber))),
        ]
      );
      const candidateNeighbors: SeatEntry[] = deskRes.rows.map((r) =>
        typeof r.payload === "string"
          ? JSON.parse(r.payload)
          : (r.payload as SeatEntry)
      );
      for (const item of unlockedMatches) {
        item.adjacentSeats = computeAdjacentSeatsForSeat(
          item.seat,
          item.room,
          candidateNeighbors
        );
      }
    }

    if (!options?.skipAnalytics && isValidEnrollment && compactQuery.length >= 4) {
      try {
        void recordSeatLookup(
          buildLookupAnalyticsDetails(compactQuery, evaluated.results),
          nowMs
        ).catch(() => {
          // Non-blocking analytics
        });
      } catch {
        // Non-blocking analytics
      }
    }

    return {
      results: evaluated.results,
      expiredCount: evaluated.expiredCount,
      releaseWindowMode,
      serverNowMs: nowMs,
      exact,
      suggestions,
      totalStoredStudents,
      activeShiftCount,
      examTitles,
      backend,
    };
  }

  const [releaseWindowMode, state] = await Promise.all([
    getReleaseWindowMode(),
    backend === "redis"
      ? getRedisClient()
          .get<SeatingDatabaseState>(REDIS_KEY)
          .then((res) => res ?? emptyState())
      : Promise.resolve(readLocalState()),
  ]);

  const examTitles = Array.from(new Set(state.datasets.map((d) => d.examTitle)));
  const result = matchSeatsInMemory(compactQuery, state.seats, state.rooms);
  const evaluated = evaluateSeatsAgainstWindow(
    result.matches,
    releaseWindowMode,
    nowMs
  );

  const unlockedMemMatches = evaluated.results.filter(
    (r): r is UnlockedExamMatch => r.status === "unlocked"
  );
  for (const item of unlockedMemMatches) {
    item.adjacentSeats = computeAdjacentSeatsForSeat(
      item.seat,
      item.room,
      state.seats
    );
  }

  if (!options?.skipAnalytics && isValidEnrollment && compactQuery.length >= 4) {
    try {
      void recordSeatLookup(
        buildLookupAnalyticsDetails(compactQuery, evaluated.results),
        nowMs
      ).catch(() => {
        // Non-blocking analytics
      });
    } catch {
      // Non-blocking analytics
    }
  }

  return {
    results: evaluated.results,
    expiredCount: evaluated.expiredCount,
    releaseWindowMode,
    serverNowMs: nowMs,
    exact: result.exact,
    suggestions: result.suggestions,
    totalStoredStudents: state.seats.length,
    activeShiftCount: state.datasets.length,
    examTitles,
    backend,
  };
}

export interface RoomSummaryItem {
  examId: string;
  examTitle: string;
  pageNumber: number;
  roomNumber: string;
  date: string;
  time: string;
  studentCount: number;
}

export async function listPublishedRooms(): Promise<RoomSummaryItem[]> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return [];

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT payload FROM seating_rooms ORDER BY exam_id DESC, page_number ASC`
    );
    return res.rows.map((r) => {
      const room =
        typeof r.payload === "string" ? JSON.parse(r.payload) : (r.payload as RoomLayout);
      return {
        examId: room.examId,
        examTitle: room.examTitle,
        pageNumber: room.pageNumber,
        roomNumber: room.roomNumber,
        date: room.date,
        time: room.time,
        studentCount: room.studentCount,
      };
    });
  }

  const state =
    backend === "redis"
      ? ((await getRedisClient().get<SeatingDatabaseState>(REDIS_KEY)) ?? emptyState())
      : readLocalState();

  return state.rooms.map((room) => ({
    examId: room.examId,
    examTitle: room.examTitle,
    pageNumber: room.pageNumber,
    roomNumber: room.roomNumber,
    date: room.date,
    time: room.time,
    studentCount: room.studentCount,
  }));
}

export async function getRoomDetails(
  examId: string,
  pageNumber: number
): Promise<{ room: RoomLayout | null; seats: SeatEntry[] }> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return { room: null, seats: [] };

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const roomRes = await pool.query(
      `SELECT payload FROM seating_rooms WHERE exam_id = $1 AND page_number = $2`,
      [examId, pageNumber]
    );
    if (roomRes.rows.length === 0) return { room: null, seats: [] };
    const room =
      typeof roomRes.rows[0].payload === "string"
        ? JSON.parse(roomRes.rows[0].payload)
        : (roomRes.rows[0].payload as RoomLayout);

    const seatsRes = await pool.query(
      `SELECT payload FROM seating_seats WHERE exam_id = $1 AND (payload->>'pageNumber')::int = $2`,
      [examId, pageNumber]
    );
    const seats: SeatEntry[] = seatsRes.rows.map((r) =>
      typeof r.payload === "string" ? JSON.parse(r.payload) : (r.payload as SeatEntry)
    );
    return { room, seats };
  }

  const state =
    backend === "redis"
      ? ((await getRedisClient().get<SeatingDatabaseState>(REDIS_KEY)) ?? emptyState())
      : readLocalState();

  const room =
    state.rooms.find((r) => r.examId === examId && r.pageNumber === pageNumber) ?? null;
  const seats = state.seats.filter(
    (s) => s.examId === examId && s.pageNumber === pageNumber
  );
  return { room, seats };
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  backend: StorageBackend;
}> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    return { ok: false, backend };
  }

  if (backend === "postgres") {
    const pool = getPgPool();
    await pool.query("SELECT 1");
    return { ok: true, backend };
  }

  if (backend === "redis") {
    await getRedisClient().ping();
    return { ok: true, backend };
  }

  return { ok: true, backend };
}

interface LocalAdminSettingsObject {
  admin_password_hash?: string;
  exam_notice?: ExamNotice;
}

function readLocalAdminSettings(): LocalAdminSettingsObject {
  if (!fs.existsSync(LOCAL_ADMIN_SETTINGS_PATH)) return {};
  try {
    return JSON.parse(
      fs.readFileSync(LOCAL_ADMIN_SETTINGS_PATH, "utf-8")
    ) as LocalAdminSettingsObject;
  } catch {
    return {};
  }
}

function writeLocalAdminSettings(patch: Partial<LocalAdminSettingsObject>): void {
  const prev = readLocalAdminSettings();
  const next: LocalAdminSettingsObject = { ...prev, ...patch };
  const dir = path.dirname(LOCAL_ADMIN_SETTINGS_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(LOCAL_ADMIN_SETTINGS_PATH, JSON.stringify(next), "utf-8");
}

function normalizeExamNotice(raw: unknown): ExamNotice {
  if (!raw || typeof raw !== "object") {
    return { active: false, message: "", updatedAt: null };
  }
  const obj = raw as { active?: unknown; message?: unknown; updatedAt?: unknown };
  const message = typeof obj.message === "string" ? obj.message.trim() : "";
  return {
    active: Boolean(obj.active) && message.length > 0,
    message,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : null,
  };
}

export async function getExamNotice(): Promise<ExamNotice> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") {
    return { active: false, message: "", updatedAt: null };
  }

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT value FROM admin_settings WHERE key = 'exam_notice'`
    );
    const raw = res.rows[0]?.value;
    if (typeof raw !== "string" || !raw) {
      return { active: false, message: "", updatedAt: null };
    }
    try {
      return normalizeExamNotice(JSON.parse(raw));
    } catch {
      return { active: false, message: "", updatedAt: null };
    }
  }

  if (backend === "redis") {
    const raw = await getRedisClient().hget<ExamNotice | string>(
      REDIS_ADMIN_SETTINGS_KEY,
      "exam_notice"
    );
    if (!raw) return { active: false, message: "", updatedAt: null };
    if (typeof raw === "string") {
      try {
        return normalizeExamNotice(JSON.parse(raw));
      } catch {
        return { active: false, message: "", updatedAt: null };
      }
    }
    return normalizeExamNotice(raw);
  }

  return normalizeExamNotice(readLocalAdminSettings().exam_notice);
}

export async function setExamNotice(next: {
  active: boolean;
  message: string;
}): Promise<ExamNotice> {
  const backend = assertConfiguredBackend();
  const cleanMessage = next.message.trim();
  const notice: ExamNotice = {
    active: Boolean(next.active) && cleanMessage.length > 0,
    message: cleanMessage,
    updatedAt: new Date().toISOString(),
  };

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO admin_settings (key, value, updated_at)
       VALUES ('exam_notice', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(notice)]
    );
    return notice;
  }

  if (backend === "redis") {
    await getRedisClient().hset(REDIS_ADMIN_SETTINGS_KEY, {
      exam_notice: JSON.stringify(notice),
    });
    return notice;
  }

  writeLocalAdminSettings({ exam_notice: notice });
  return notice;
}

export async function getAdminPasswordHash(): Promise<string | null> {
  const backend = getStorageBackendName();
  if (backend === "unconfigured") return null;

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT value FROM admin_settings WHERE key = 'admin_password_hash'`
    );
    const val = res.rows[0]?.value;
    return typeof val === "string" && val.length > 0 ? val : null;
  }

  if (backend === "redis") {
    const val = await getRedisClient().hget<string>(
      REDIS_ADMIN_SETTINGS_KEY,
      "admin_password_hash"
    );
    return typeof val === "string" && val.length > 0 ? val : null;
  }

  const parsed = readLocalAdminSettings();
  return typeof parsed.admin_password_hash === "string" &&
    parsed.admin_password_hash.length > 0
    ? parsed.admin_password_hash
    : null;
}

export async function setAdminPasswordHash(hash: string): Promise<void> {
  const backend = assertConfiguredBackend();

  if (backend === "postgres") {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO admin_settings (key, value, updated_at)
       VALUES ('admin_password_hash', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [hash]
    );
    return;
  }

  if (backend === "redis") {
    await getRedisClient().hset(REDIS_ADMIN_SETTINGS_KEY, {
      admin_password_hash: hash,
    });
    return;
  }

  writeLocalAdminSettings({ admin_password_hash: hash });
}
