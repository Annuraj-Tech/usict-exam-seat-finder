"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ClipboardList,
  Clock,
  Compass,
  Download,
  GraduationCap,
  Info,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Timer,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import type {
  ExamNotice,
  ReleaseWindowMode,
  StudentExamResult,
  UnlockedExamMatch,
  SeatEntry,
} from "@/lib/types";
import { getRoomLocationHint } from "@/lib/room-helper";
import { downloadSeatPassPng } from "@/lib/seat-pass";
import { ClassroomMiniMap } from "./ClassroomMiniMap";
import { UniversityBanner } from "./UniversityBanner";
import { UniversityFooter } from "./UniversityFooter";

const LAST_SEAT_CACHE_KEY = "exam_seat_finder:last_lookup:v2";

interface CachedLookup {
  query: string;
  results: UnlockedExamMatch[];
  exact: boolean;
  savedAt: string;
}

interface StudentLookupClientProps {
  initialPortalDisabled: boolean;
  initialPortalDisabledMessage: string;
  initialExamNotice?: ExamNotice;
  initialTotalStudents: number;
  initialShiftCount: number;
  initialExamTitles: string[];
  initialReleaseWindowMode: ReleaseWindowMode;
  initialServerNowMs: number;
  initialQuery?: string;
  initialResults?: StudentExamResult[];
  initialExpiredCount?: number;
  initialExact?: boolean;
  initialSuggestions?: string[];
  initialError?: string | null;
}

function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "00:00:00";
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (days > 0) {
    return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  }
  return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
}

export function StudentLookupClient({
  initialPortalDisabled,
  initialPortalDisabledMessage,
  initialExamNotice,
  initialTotalStudents,
  initialShiftCount,
  initialExamTitles,
  initialReleaseWindowMode,
  initialServerNowMs,
  initialQuery = "",
  initialResults = [],
  initialExpiredCount = 0,
  initialExact = false,
  initialSuggestions = [],
  initialError = null,
}: StudentLookupClientProps) {
  const [portalDisabled, setPortalDisabled] = useState(initialPortalDisabled);
  const [portalDisabledMessage, setPortalDisabledMessage] = useState(
    initialPortalDisabledMessage
  );
  const [examNotice, setExamNotice] = useState<ExamNotice>(
    initialExamNotice ?? { active: false, message: "", updatedAt: null }
  );
  const [showInstructions, setShowInstructions] = useState(true);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<StudentExamResult[]>(initialResults);
  const [expiredCount, setExpiredCount] = useState(initialExpiredCount);
  const [releaseWindowMode, setReleaseWindowMode] = useState<ReleaseWindowMode>(
    initialReleaseWindowMode
  );
  const [exact, setExact] = useState(initialExact);
  const [suggestions, setSuggestions] = useState<string[]>(initialSuggestions);
  const [hasSearched, setHasSearched] = useState(
    Boolean(initialQuery.trim()) && !initialError
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [totalStored, setTotalStored] = useState(initialTotalStudents);
  const [shiftCount, setShiftCount] = useState(initialShiftCount);
  const [examTitles, setExamTitles] = useState<string[]>(initialExamTitles);
  const [fromOfflineCache, setFromOfflineCache] = useState<string | null>(null);
  const [savingPassId, setSavingPassId] = useState<string | null>(null);
  const [copiedCardKey, setCopiedCardKey] = useState<string | null>(null);

  // Sync client clock with server clock so countdowns stay accurate even if phone clock drifts
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(
    () => initialServerNowMs - Date.now()
  );
  const [nowMs, setNowMs] = useState<number>(() => initialServerNowMs);
  const autoUnlockedRef = useRef<Set<string>>(new Set());
  const autoExpiredRef = useRef<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  const saveUnlockedToCache = useCallback(
    (q: string, nextResults: StudentExamResult[], isExact: boolean) => {
      try {
        const unlockedOnly = nextResults.filter(
          (r): r is UnlockedExamMatch => r.status === "unlocked"
        );
        if (unlockedOnly.length === 0) return;
        const payload: CachedLookup = {
          query: q,
          results: unlockedOnly,
          exact: isExact,
          savedAt: new Date().toISOString(),
        };
        localStorage.setItem(LAST_SEAT_CACHE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    },
    []
  );

  const readValidCache = useCallback(
    (referenceNowMs: number): CachedLookup | null => {
      try {
        const raw = localStorage.getItem(LAST_SEAT_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as CachedLookup;
        if (!parsed || !Array.isArray(parsed.results)) return null;

        // Automatically expire any seat whose exam end time has passed
        const stillValid = parsed.results.filter(
          (item) =>
            item.endTimestampMs === null || referenceNowMs <= item.endTimestampMs
        );

        if (stillValid.length === 0) {
          localStorage.removeItem(LAST_SEAT_CACHE_KEY);
          return null;
        }

        if (stillValid.length !== parsed.results.length) {
          localStorage.setItem(
            LAST_SEAT_CACHE_KEY,
            JSON.stringify({ ...parsed, results: stillValid })
          );
        }

        return { ...parsed, results: stillValid };
      } catch {
        return null;
      }
    },
    []
  );

  const runSearch = useCallback(
    async (searchTerm: string) => {
      const trimmed = searchTerm.trim();
      if (!trimmed) {
        setHasSearched(false);
        setResults([]);
        setExpiredCount(0);
        setSuggestions([]);
        setError(null);
        setFromOfflineCache(null);
        return;
      }

      const compact = trimmed.replace(/\s+/g, "");
      if (!/^\d{4,20}$/.test(compact)) {
        setHasSearched(false);
        setResults([]);
        setExpiredCount(0);
        setSuggestions([]);
        setFromOfflineCache(null);
        setError("Please enter a valid Enrollment Number.");
        return;
      }

      setLoading(true);
      setError(null);
      setHasSearched(true);
      setFromOfflineCache(null);
      setSuggestions([]);

      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("q");
        url.searchParams.set("roll", compact);
        window.history.replaceState({}, "", url.toString());

        const res = await fetch(`/api/search?q=${encodeURIComponent(compact)}`);
        const data = await res.json();
        if (res.status === 503 && data?.portalDisabled) {
          setPortalDisabled(true);
          if (typeof data.message === "string" && data.message.trim()) {
            setPortalDisabledMessage(data.message.trim());
          }
          setResults([]);
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || "Unable to search seating records.");
        }

        const serverNow =
          typeof data.serverNowMs === "number" ? data.serverNowMs : Date.now();
        setClockOffsetMs(serverNow - Date.now());
        setNowMs(serverNow);

        const nextResults = (data.results ?? []) as StudentExamResult[];
        const isExact = Boolean(data.exact);
        setResults(nextResults);
        setExpiredCount(Number(data.expiredCount ?? 0));
        if (data.releaseWindowMode) {
          setReleaseWindowMode(data.releaseWindowMode);
        }
        setExact(isExact);
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        if (typeof data.totalStoredStudents === "number") {
          setTotalStored(data.totalStoredStudents);
        }
        if (typeof data.activeShiftCount === "number") {
          setShiftCount(data.activeShiftCount);
        }
        if (Array.isArray(data.examTitles)) {
          setExamTitles(data.examTitles);
        }
        if (data.examNotice) {
          setExamNotice(data.examNotice as ExamNotice);
        }
        saveUnlockedToCache(trimmed, nextResults, isExact);
      } catch (err) {
        const cached = readValidCache(Date.now() + clockOffsetMs);
        if (cached && cached.query.toLowerCase() === trimmed.toLowerCase()) {
          setResults(cached.results);
          setExact(cached.exact);
          setFromOfflineCache(cached.savedAt);
          setError(null);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Network error. Please try again."
          );
          setResults([]);
        }
      } finally {
        setLoading(false);
      }
    },
    [clockOffsetMs, readValidCache, saveUnlockedToCache]
  );

  // Initial mount: cache valid unlocked results OR restore non-expired cache
  useEffect(() => {
    if (initialPortalDisabled) {
      return;
    }

    if (initialQuery.trim()) {
      if (initialResults.length > 0) {
        saveUnlockedToCache(initialQuery.trim(), initialResults, initialExact);
      }
      return;
    }

    const cached = readValidCache(initialServerNowMs);
    if (cached) {
      setQuery(cached.query);
      setResults(cached.results);
      setExact(cached.exact);
      setHasSearched(true);
      setFromOfflineCache(cached.savedAt);
    }

    fetch("/api/search?q=")
      .then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }))
      .then(({ status, data }) => {
        if (!data) return;
        if (status === 503 && data.portalDisabled) {
          setPortalDisabled(true);
          if (typeof data.message === "string" && data.message.trim()) {
            setPortalDisabledMessage(data.message.trim());
          }
          return;
        }
        if (typeof data.serverNowMs === "number") {
          setClockOffsetMs(data.serverNowMs - Date.now());
          setNowMs(data.serverNowMs);
        }
        if (data.releaseWindowMode) {
          setReleaseWindowMode(data.releaseWindowMode);
        }
        if (typeof data.totalStoredStudents === "number") {
          setTotalStored(data.totalStoredStudents);
        }
        if (typeof data.activeShiftCount === "number") {
          setShiftCount(data.activeShiftCount);
        }
        if (Array.isArray(data.examTitles)) {
          setExamTitles(data.examTitles);
        }
        if (data.examNotice) {
          setExamNotice(data.examNotice as ExamNotice);
        }
      })
      .catch(() => {});
  }, [
    initialPortalDisabled,
    initialQuery,
    initialResults,
    initialExact,
    initialServerNowMs,
    readValidCache,
    saveUnlockedToCache,
  ]);

  // Live 1-second ticker for countdowns + automatic unlock/expiry transitions
  useEffect(() => {
    if (results.length === 0) return;

    const timer = setInterval(() => {
      const current = Date.now() + clockOffsetMs;
      setNowMs(current);

      // 1. Auto-unlock locked card when unlockTimestampMs arrives
      for (const item of results) {
        if (
          item.status === "locked" &&
          current >= item.unlockTimestampMs &&
          !autoUnlockedRef.current.has(item.examId)
        ) {
          autoUnlockedRef.current.add(item.examId);
          if (query.trim()) {
            runSearch(query);
          }
          return;
        }
      }

      // 2. Auto-expire unlocked card when endTimestampMs passes (unless Testing Mode)
      if (releaseWindowMode !== "always") {
        const newlyExpired = results.some(
          (item) =>
            item.status === "unlocked" &&
            item.endTimestampMs !== null &&
            current > item.endTimestampMs &&
            !autoExpiredRef.current.has(item.seat.id)
        );
        if (newlyExpired) {
          for (const item of results) {
            if (
              item.status === "unlocked" &&
              item.endTimestampMs !== null &&
              current > item.endTimestampMs
            ) {
              autoExpiredRef.current.add(item.seat.id);
            }
          }
          // Purge expired items from localStorage and refresh from server for next shift
          readValidCache(current);
          if (query.trim()) {
            runSearch(query);
          } else {
            setResults((prev) =>
              prev.filter(
                (r) =>
                  r.status === "locked" ||
                  r.endTimestampMs === null ||
                  current <= r.endTimestampMs
              )
            );
          }
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [results, clockOffsetMs, releaseWindowMode, query, runSearch, readValidCache]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    autoUnlockedRef.current.clear();
    autoExpiredRef.current.clear();
    runSearch(query);
  }

  function handleClear() {
    setQuery("");
    setResults([]);
    setExpiredCount(0);
    setSuggestions([]);
    setHasSearched(false);
    setError(null);
    setFromOfflineCache(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("roll");
    url.searchParams.delete("q");
    window.history.replaceState({}, "", url.toString());
    inputRef.current?.focus();
  }

  async function handleCopyDirectLink(rollOrName: string, cardKey: string) {
    try {
      const url = new URL(window.location.origin);
      url.searchParams.set("roll", rollOrName.trim());
      await navigator.clipboard.writeText(url.toString());
      setCopiedCardKey(cardKey);
      setTimeout(() => {
        setCopiedCardKey((curr) => (curr === cardKey ? null : curr));
      }, 2200);
    } catch {
      // Clipboard blocked in unsupported context
    }
  }

  async function handleSaveSeatPass(seat: SeatEntry) {
    setSavingPassId(seat.id);
    try {
      await downloadSeatPassPng(seat);
    } finally {
      setSavingPassId(null);
    }
  }

  const noticeText =
    releaseWindowMode === "always"
      ? "Notice: All scheduled examination seating details are currently open for viewing."
      : releaseWindowMode === "90m"
        ? "Note: Seating details become available 90 minutes prior to the scheduled exam time."
        : "Note: Seating details become available 30 minutes prior to the scheduled exam time.";

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-slate-900 via-slate-900 to-slate-50">
      {/* University Branding Header */}
      <UniversityBanner
        maxWidthClass="max-w-xl"
        rightSlot={
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Admin Login
          </Link>
        }
      />

      {/* Compact Dark Hero Header */}
      <header className="mx-auto max-w-xl px-4 pt-5 pb-6 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-400/30">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight sm:text-lg">
                USICT Examination Seating Allocation System
              </h1>
              <p className="text-[11px] text-slate-400">
                Room, Row &amp; Desk Assignment Locator
              </p>
            </div>
          </div>

          {portalDisabled ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-400/25">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              Portal Offline
            </span>
          ) : totalStored > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/25">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {shiftCount > 1
                ? `${shiftCount} Active Schedules • ${totalStored} Seats`
                : `${totalStored} Seats Published`}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-400/25">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              No Schedule Published
            </span>
          )}
        </div>

        {!portalDisabled && totalStored > 0 && examTitles.length > 0 && (
          <p className="mt-3 text-xs font-medium text-slate-300">
            {shiftCount > 1 ? "Active Examinations: " : "Active Examination: "}
            <span className="font-bold text-white">
              {examTitles.join(" • ")}
            </span>
          </p>
        )}
      </header>

      {/* Main Search & Results Container */}
      <main className="mx-auto w-full max-w-xl px-4 pb-16">
        {portalDisabled ? (
          <section className="rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-xl shadow-slate-900/10 sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <Clock className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-extrabold text-slate-900 sm:text-xl">
              Portal Temporarily Unavailable
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
              {portalDisabledMessage}
            </p>
          </section>
        ) : (
          <>
            {examNotice.active && examNotice.message.trim() && (
              <div
                role="alert"
                className="mb-4 overflow-hidden rounded-2xl border border-amber-300 bg-amber-50 shadow-lg shadow-slate-900/15"
              >
                <div className="flex items-center gap-2 bg-[#7A1C1C] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                  Examination Cell Notice
                </div>
                <p className="px-4 py-3 text-sm font-semibold leading-relaxed text-slate-900">
                  {examNotice.message}
                </p>
              </div>
            )}

            {/* Search Card */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xl shadow-slate-900/10 sm:p-6">
          <form onSubmit={handleSubmit} className="space-y-3">
            <label
              htmlFor="seat-search-input"
              className="block text-sm font-semibold text-slate-700"
            >
              Search Examination Seating
            </label>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                ref={inputRef}
                id="seat-search-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Enter Enrollment Number"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 py-3.5 pr-11 pl-11 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-3 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-base font-bold text-white shadow-md shadow-emerald-600/25 transition active:scale-[0.99] hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Searching...
                </>
              ) : (
                <>
                  <Search className="h-5 w-5" />
                  Find My Seat
                </>
              )}
            </button>
          </form>

          <p className="mt-3 text-center text-xs text-slate-500">
            Example:{" "}
            <span className="font-mono font-medium text-slate-700">
              116403224
            </span>{" "}
            or{" "}
            <span className="font-mono font-medium text-slate-700">
              00116404525
            </span>
          </p>

          {/* Prominent Release Window Notice */}
          <div
            className={`mt-3.5 flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${
              releaseWindowMode === "always"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-sky-200 bg-sky-50 text-sky-900"
            }`}
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="font-medium">{noticeText}</p>
          </div>
        </section>

        {/* Error Alert */}
        {error && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Invalid Enrollment Number</p>
              <p className="mt-0.5 text-red-700">{error}</p>
            </div>
          </div>
        )}

        {/* All Scheduled Exams Ended State */}
        {hasSearched &&
          !loading &&
          !error &&
          results.length === 0 &&
          expiredCount > 0 && (
            <div className="mt-5 rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
                <Clock className="h-6 w-6" />
              </div>
              <h2 className="mt-3 text-lg font-bold text-slate-900">
                No Upcoming Exam Active
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                No active or upcoming exam seating found for{" "}
                <span className="font-mono font-bold text-slate-800">
                  {query.trim()}
                </span>{" "}
                at this time.
              </p>
            </div>
          )}

        {/* Not Found State + "Did you mean?" Typo Suggestions */}
        {hasSearched &&
          !loading &&
          !error &&
          results.length === 0 &&
          expiredCount === 0 && (
            <div className="mt-5 rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h2 className="mt-3 text-lg font-bold text-slate-900">
                No Seating Record Found for &ldquo;{query.trim()}&rdquo;
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                {totalStored === 0
                  ? "No examination seating schedule has been published yet. Please refer to the examination notice board."
                  : "Please verify your Enrollment Number and try again."}
              </p>

              {suggestions.length > 0 && (
                <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-left">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                    Did you mean?
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => {
                          setQuery(sug);
                          runSearch(sug);
                        }}
                        className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-emerald-900 shadow-2xs transition active:scale-[0.98] hover:bg-emerald-100"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        {/* Offline Cache Indicator */}
        {fromOfflineCache && results.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 text-emerald-700" />
              Displaying previously saved seating record (offline view)
            </span>
            <button
              type="button"
              onClick={() => runSearch(query)}
              className="font-bold text-emerald-700 underline hover:text-emerald-900"
            >
              Refresh
            </button>
          </div>
        )}

        {/* Multi-Shift / Partial Match Notice */}
        {hasSearched && !loading && results.length > 1 && exact && (
          <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900">
            Found <span className="font-bold">{results.length} upcoming exams</span>{" "}
            for <span className="font-mono font-bold">{query.trim()}</span>,
            sorted chronologically by date and time.
          </div>
        )}

        {hasSearched && !loading && results.length > 0 && !exact && (
          <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-900">
            Showing {results.length} partial{" "}
            {results.length === 1 ? "match" : "matches"} for{" "}
            <span className="font-bold">&ldquo;{query.trim()}&rdquo;</span>
          </div>
        )}

        {/* Result Cards (Locked Countdown or Unlocked Seat) */}
        <div className="mt-4 space-y-5">
          {results.map((item, idx) => {
            if (item.status === "locked") {
              const remainingMs = Math.max(0, item.unlockTimestampMs - nowMs);
              return (
                <article
                  key={`locked_${item.examId}_${item.displayValue}_${idx}`}
                  className="overflow-hidden rounded-3xl border border-amber-200 bg-white shadow-lg shadow-slate-200/70"
                >
                  {results.length > 1 && exact && (
                    <div className="flex items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50 px-5 py-2 text-[11px] font-bold text-indigo-900">
                      <span>
                        Exam {idx + 1} of {results.length}
                      </span>
                      <span className="text-indigo-700">
                        {[item.date, item.time].filter(Boolean).join(" • ")}
                      </span>
                    </div>
                  )}

                  <div className="bg-slate-900 px-5 py-4 text-white">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30">
                          <Lock className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
                            Seating Details Locked
                          </p>
                          <h2 className="text-lg font-extrabold tracking-tight">
                            {item.examTitle}
                          </h2>
                        </div>
                      </div>

                      <div className="rounded-xl bg-white/10 px-3 py-1.5 text-right ring-1 ring-white/15">
                        <p className="text-[10px] uppercase tracking-wider text-slate-300">
                          {item.isName ? "Student Name" : "Enrollment Number"}
                        </p>
                        <p className="font-mono text-sm font-bold text-white">
                          {item.displayValue}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 p-5">
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-bold text-amber-950">
                        Examination Scheduled:{" "}
                        {[item.courseSummary, item.date, item.time]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                      <p className="mt-1.5 text-xs font-medium text-amber-800">
                        Room and desk assignment will unlock automatically{" "}
                        {item.unlockBeforeMinutes} minutes prior to the scheduled start time.
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3.5 text-white">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300">
                        <Timer className="h-4 w-4 text-emerald-400" />
                        Unlocks in
                      </span>
                      <span className="font-mono text-xl font-extrabold tracking-wider text-emerald-400">
                        {formatCountdown(remainingMs)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        handleCopyDirectLink(
                          item.displayValue,
                          `locked_${item.examId}_${idx}`
                        )
                      }
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                    >
                      {copiedCardKey === `locked_${item.examId}_${idx}` ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-600" />
                          Direct Link Copied!
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4 text-slate-500" />
                          Copy Direct Link
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            }

            const { seat, room, adjacentSeats } = item;
            const locationHint = getRoomLocationHint(seat.roomNumber);
            return (
              <article
                key={seat.id}
                className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg shadow-slate-200/70"
              >
                {results.length > 1 && exact && (
                  <div className="flex items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50 px-5 py-2 text-[11px] font-bold text-indigo-900">
                    <span>
                      Exam {idx + 1} of {results.length}
                    </span>
                    <span className="text-indigo-700">
                      {[seat.date, seat.time].filter(Boolean).join(" • ")}
                    </span>
                  </div>
                )}

                {/* Top Highlight Banner: Room Number + Block/Floor Badge */}
                <div className="bg-slate-900 px-5 py-4 text-white">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
                        Assigned Examination Room
                      </p>
                      <h2 className="mt-0.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
                        {seat.roomNumber}
                      </h2>
                      {locationHint && (
                        <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/35">
                          <Building2 className="h-3.5 w-3.5" />
                          {locationHint}
                        </span>
                      )}
                    </div>
                    <div className="rounded-xl bg-white/10 px-3 py-1.5 text-right ring-1 ring-white/15">
                      <p className="text-[10px] uppercase tracking-wider text-slate-300">
                        {seat.isName ? "Student Name" : "Enrollment Number"}
                      </p>
                      <p className="font-mono text-sm font-bold text-white">
                        {seat.displayValue}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-300">
                    {seat.examTitle}
                  </p>
                </div>

                {/* Exact Desk Location Callout */}
                <div className="border-b border-emerald-100 bg-emerald-50 px-5 py-3.5">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Exact Desk Assignment
                      </p>
                      <p className="mt-0.5 text-base font-extrabold text-emerald-950">
                        {seat.rowLabel} &bull; {seat.columnPosition} &bull; Desk #
                        {seat.deskNumber} from front
                      </p>
                    </div>
                  </div>
                </div>

                {/* Details Grid */}
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5">
                      <Calendar className="h-4 w-4 shrink-0 text-slate-500" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Exam Date
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {seat.date || "See notice"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5">
                      <Clock className="h-4 w-4 shrink-0 text-slate-500" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Exam Time
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {seat.time || "See notice"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5">
                      <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Subject / Course
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {seat.courseSummary || "Refer to Room Header"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5">
                      <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Programme / Branch
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {seat.branch}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Bench Partner / Adjacent Seat Verification */}
                  {Array.isArray(adjacentSeats) && adjacentSeats.length > 0 && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5">
                      <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-700">
                          Bench Partner / Adjacent Seat
                        </p>
                        <div className="mt-0.5 space-y-0.5 text-sm font-semibold text-slate-800">
                          {adjacentSeats.map((adj, aIdx) => (
                            <p key={`${adj.side}_${aIdx}`} className="leading-snug">
                              {adjacentSeats.length > 1 ? `${adj.side}: ` : ""}
                              {adj.vacant ? (
                                <span className="text-slate-600">
                                  Vacant / Single Seat
                                  {adj.branch ? ` (${adj.branch})` : ""}
                                </span>
                              ) : (
                                <span>
                                  {[adj.branch, adj.displayValue]
                                    .filter(Boolean)
                                    .join(" • ")}
                                  <span className="ml-1.5 text-xs font-medium text-sky-800">
                                    ({adj.side} side)
                                  </span>
                                </span>
                              )}
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Saveable Seat Pass (PNG) & Copy Direct Link */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={savingPassId === seat.id}
                      onClick={() => handleSaveSeatPass(seat)}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition active:scale-[0.99] hover:bg-slate-800 disabled:bg-slate-400"
                    >
                      {savingPassId === seat.id ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <Download className="h-4 w-4 text-emerald-400" />
                          Save Seat Pass (PNG)
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleCopyDirectLink(seat.displayValue, seat.id)
                      }
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-2xs transition active:scale-[0.99] hover:bg-slate-50"
                    >
                      {copiedCardKey === seat.id ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-600" />
                          Direct Link Copied!
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4 text-slate-500" />
                          Copy Direct Link
                        </>
                      )}
                    </button>
                  </div>

                  {/* Visual Classroom Mini-Grid */}
                  {room && (
                    <ClassroomMiniMap
                      room={room}
                      seat={seat}
                      adjacentSeats={adjacentSeats}
                    />
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {/* Official Examination Hall Instructions */}
        {!loading && results.some((r) => r.status === "unlocked") && (
          <section className="mt-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setShowInstructions((v) => !v)}
              aria-expanded={showInstructions}
              className="flex w-full items-center justify-between gap-3 bg-slate-50 px-5 py-3.5 text-left transition hover:bg-slate-100"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#7A1C1C] text-white">
                  <ClipboardList className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-sm font-bold text-slate-900">
                    Examination Hall Instructions
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Mandatory guidelines for USICT / GGSIPU examinees
                  </span>
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                  showInstructions ? "rotate-180" : ""
                }`}
              />
            </button>

            {showInstructions && (
              <ul className="divide-y divide-slate-100 border-t border-slate-200 px-5 py-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
                <li className="flex items-start gap-2.5 py-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-[#7A1C1C]">
                    1
                  </span>
                  <span>
                    Report to the allotted examination room at least{" "}
                    <strong className="font-semibold text-slate-900">
                      15 minutes prior
                    </strong>{" "}
                    to the scheduled commencement time.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 py-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-[#7A1C1C]">
                    2
                  </span>
                  <span>
                    Carry your valid{" "}
                    <strong className="font-semibold text-slate-900">
                      University Admit Card
                    </strong>{" "}
                    and{" "}
                    <strong className="font-semibold text-slate-900">
                      USICT Student ID Card
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5 py-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-[#7A1C1C]">
                    3
                  </span>
                  <span>
                    <strong className="font-semibold text-slate-900">
                      Mobile phones, smartwatches, and programmable electronic devices
                    </strong>{" "}
                    are strictly prohibited inside the examination hall.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 py-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-[#7A1C1C]">
                    4
                  </span>
                  <span>
                    Occupy only the designated{" "}
                    <strong className="font-semibold text-slate-900">
                      Row, Column, and Desk Number
                    </strong>{" "}
                    assigned above.
                  </span>
                </li>
              </ul>
            )}
          </section>
        )}
          </>
        )}
      </main>

      <UniversityFooter maxWidthClass="max-w-xl" />
    </div>
  );
}
