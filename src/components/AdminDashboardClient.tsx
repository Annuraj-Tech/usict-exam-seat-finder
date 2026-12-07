"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Database,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  ParsedSeatingData,
  ReleaseWindowMode,
  RoomLayout,
  SeatEntry,
  SeatingDatabaseState,
} from "@/lib/types";
import { formatIstClock } from "@/lib/exam-window";
import type { RoomSummaryItem, StorageBackend } from "@/lib/storage";
import { getRoomLocationHint } from "@/lib/room-helper";
import { QrPosterCard } from "./QrPosterCard";
import { UniversityBanner } from "./UniversityBanner";
import { UniversityFooter } from "./UniversityFooter";

export interface AdminSummary {
  backend: StorageBackend;
  updatedAt: string | null;
  datasets: SeatingDatabaseState["datasets"];
  totalRooms: number;
  totalStudents: number;
  lookupsToday?: number;
}

interface AdminDashboardClientProps {
  initialAuthenticated: boolean;
  initialPasswordConfigured: boolean;
  initialIsDevFallback: boolean;
  initialSummary: AdminSummary | null;
  initialReleaseWindowMode: ReleaseWindowMode;
  initialSummaryError?: string | null;
}

const BACKEND_LABEL: Record<StorageBackend, string> = {
  postgres: "Supabase / PostgreSQL",
  redis: "Upstash Redis",
  "local-dev-json": "Local Dev JSON (.data/)",
  unconfigured: "Not Configured (Set Env Vars)",
};

const RELEASE_OPTIONS: Array<{
  mode: ReleaseWindowMode;
  label: string;
  desc: string;
}> = [
  {
    mode: "30m",
    label: "30 mins before exam",
    desc: "Default • Locks seat until 30 mins before start & hides after exam ends",
  },
  {
    mode: "90m",
    label: "90 mins before exam",
    desc: "Extended window • Unlocks 1.5 hours early & hides after exam ends",
  },
  {
    mode: "always",
    label: "Always Show (Testing Mode)",
    desc: "Bypasses IST time lock so you can preview any uploaded PDF anytime",
  },
];

export function AdminDashboardClient({
  initialAuthenticated,
  initialPasswordConfigured,
  initialIsDevFallback,
  initialSummary,
  initialReleaseWindowMode,
  initialSummaryError = null,
}: AdminDashboardClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [passwordConfigured] = useState(initialPasswordConfigured);
  const [isDevFallback, setIsDevFallback] = useState(initialIsDevFallback);
  const [summary, setSummary] = useState<AdminSummary | null>(initialSummary);
  const [releaseWindowMode, setReleaseWindowMode] = useState<ReleaseWindowMode>(
    initialReleaseWindowMode
  );
  const [savingWindowMode, setSavingWindowMode] = useState(false);
  const [istClockText, setIstClockText] = useState<string>("");
  const [summaryError, setSummaryError] = useState<string | null>(initialSummaryError);

  // Login form state
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // PDF upload & parsing preview state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<ParsedSeatingData | null>(null);

  // Publish & Clear state
  const [publishing, setPublishing] = useState<"replace" | "append" | null>(null);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteShiftId, setConfirmDeleteShiftId] = useState<string | null>(null);
  const [deletingShiftId, setDeletingShiftId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Change Password state
  const [isChangePwPanelOpen, setIsChangePwPanelOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showChangePw, setShowChangePw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [changePwMessage, setChangePwMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function closeChangePwPanel() {
    setIsChangePwPanelOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowChangePw(false);
  }

  // Room Inspector state
  const [roomList, setRoomList] = useState<RoomSummaryItem[]>([]);
  const [selectedRoomKey, setSelectedRoomKey] = useState<string>("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectedRoom, setInspectedRoom] = useState<{
    room: RoomLayout;
    seats: SeatEntry[];
  } | null>(null);

  const refreshRoomList = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/rooms");
      if (!res.ok) return;
      const data = await res.json();
      setRoomList(Array.isArray(data.rooms) ? data.rooms : []);
    } catch {
      // Ignore silent refresh error
    }
  }, []);

  useEffect(() => {
    setIstClockText(formatIstClock());
    const id = setInterval(() => setIstClockText(formatIstClock()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (authenticated && summary && summary.totalRooms > 0) {
      refreshRoomList();
    } else if (!authenticated || !summary || summary.totalRooms === 0) {
      setRoomList([]);
      setSelectedRoomKey("");
      setInspectedRoom(null);
    }
  }, [authenticated, summary, refreshRoomList]);

  async function handleReleaseWindowChange(nextMode: ReleaseWindowMode) {
    setSavingWindowMode(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ releaseWindowMode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update release window.");
      }
      setReleaseWindowMode(data.releaseWindowMode);
      const label =
        RELEASE_OPTIONS.find((o) => o.mode === nextMode)?.label ?? nextMode;
      setStatusBanner({
        type: "success",
        text: `Seat release window updated to: ${label}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save setting.",
      });
    } finally {
      setSavingWindowMode(false);
    }
  }

  async function handleInspectRoomChange(key: string) {
    setSelectedRoomKey(key);
    if (!key) {
      setInspectedRoom(null);
      return;
    }
    const [examId, pageStr] = key.split("::");
    setInspectLoading(true);
    try {
      const res = await fetch(
        `/api/admin/rooms?examId=${encodeURIComponent(examId)}&pageNumber=${encodeURIComponent(pageStr)}`
      );
      const data = await res.json();
      if (res.ok && data.room) {
        setInspectedRoom({ room: data.room, seats: data.seats ?? [] });
      }
    } finally {
      setInspectLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);

    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Sign-in failed.");
      }
      setAuthenticated(true);
      setIsDevFallback(Boolean(data.isDevFallback));
      setSummary(data.summary ?? null);
      if (data.releaseWindowMode) {
        setReleaseWindowMode(data.releaseWindowMode);
      }
      setSummaryError(null);
      setPassword("");
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
    setParsedPreview(null);
    setStatusBanner(null);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);
    setParsing(true);
    setParseError(null);
    setParsedPreview(null);
    setStatusBanner(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/admin/parse", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to parse PDF.");
      }
      setParsedPreview(data.parsed as ParsedSeatingData);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Failed to parse PDF.");
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handlePublish(mode: "replace" | "append") {
    if (!parsedPreview) return;
    setPublishing(mode);
    setStatusBanner(null);

    try {
      const res = await fetch("/api/admin/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parsed: parsedPreview, mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Publish failed.");
      }
      setSummary(data.summary);
      setSummaryError(null);
      setStatusBanner({
        type: "success",
        text:
          mode === "replace"
            ? `Published ${parsedPreview.totalStudents} seats across ${parsedPreview.rooms.length} rooms live!`
            : `Added shift "${parsedPreview.examTitle}" (${parsedPreview.totalStudents} seats) to live database!`,
      });
      setParsedPreview(null);
      setSelectedFileName(null);
      setSelectedRoomKey("");
      setInspectedRoom(null);
      await refreshRoomList();
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to publish.",
      });
    } finally {
      setPublishing(null);
    }
  }

  async function handleDeleteShift(examId: string, examTitle: string) {
    setDeletingShiftId(examId);
    setStatusBanner(null);
    try {
      const res = await fetch(
        `/api/admin/shifts?examId=${encodeURIComponent(examId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete shift.");
      }
      setSummary(data.summary);
      setConfirmDeleteShiftId(null);
      setSelectedRoomKey("");
      setInspectedRoom(null);
      await refreshRoomList();
      setStatusBanner({
        type: "success",
        text: `Removed shift "${examTitle}".`,
      });
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete shift.",
      });
    } finally {
      setDeletingShiftId(null);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setChangePwMessage(null);

    if (newPassword.trim().length < 6) {
      setChangePwMessage({
        type: "error",
        text: "New password must be at least 6 characters long.",
      });
      return;
    }

    if (newPassword.trim() !== confirmPassword.trim()) {
      setChangePwMessage({
        type: "error",
        text: "New password and confirmation do not match.",
      });
      return;
    }

    setChangingPw(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
          confirmPassword: confirmPassword.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not update password.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setIsDevFallback(false);
      setIsChangePwPanelOpen(false);
      setChangePwMessage({
        type: "success",
        text: "Admin password updated! Use your new password next time you sign in.",
      });
    } catch (err) {
      setChangePwMessage({
        type: "error",
        text:
          err instanceof Error ? err.message : "Failed to update password.",
      });
    } finally {
      setChangingPw(false);
    }
  }

  async function handleClearAll() {
    setClearing(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/admin/clear", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Clear failed.");
      }
      setSummary(data.summary);
      setConfirmClear(false);
      setRoomList([]);
      setSelectedRoomKey("");
      setInspectedRoom(null);
      setStatusBanner({
        type: "success",
        text: "All published seating data has been cleared.",
      });
    } catch (err) {
      setStatusBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to clear data.",
      });
    } finally {
      setClearing(false);
    }
  }

  // Sample rows: mix first few + any named rows so admin can verify names too
  const previewSamples = parsedPreview
    ? [
        ...parsedPreview.seats.slice(0, 6),
        ...parsedPreview.seats.filter((s) => s.isName).slice(0, 4),
      ].filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx)
    : [];

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      {/* University Branding Banner */}
      <UniversityBanner
        maxWidthClass="max-w-2xl"
        rightSlot={
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Student View
          </Link>
        }
      />

      {/* Top Admin Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-bold">Coordinator Admin</h1>
            <p className="text-[11px] text-slate-400">
              Upload PDFs &amp; Generate Notice Board QR
            </p>
          </div>

          {authenticated && (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 py-5 pb-16">
        {!authenticated ? (
          /* Mobile Login Form */
          <section className="mx-auto mt-4 max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-md">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-emerald-400">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-center text-xl font-bold text-slate-900">
              Admin Sign In
            </h2>
            <p className="mt-1 text-center text-sm text-slate-500">
              Enter your admin password to upload seating PDFs from your phone.
            </p>

            {!passwordConfigured && (
              <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <strong>ADMIN_PASSWORD</strong> is not set in environment variables.
                Add it in Vercel Project Settings &rarr; Environment Variables.
              </div>
            )}

            {isDevFallback && (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Local dev mode: default password is{" "}
                <code className="font-mono font-bold">admin123</code> (set{" "}
                <code className="font-mono">ADMIN_PASSWORD</code> in{" "}
                <code className="font-mono">.env.local</code>).
              </div>
            )}

            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="admin-pw"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
                >
                  Admin Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="admin-pw"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter admin password"
                    autoComplete="current-password"
                    required
                    className="w-full rounded-2xl border-2 border-slate-200 bg-slate-50 py-3 pr-11 pl-4 text-base text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-3 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" />
                    ) : (
                      <Eye className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </div>

              {loginError && (
                <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={loginLoading || !passwordConfigured}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-base font-bold text-white transition active:scale-[0.99] hover:bg-slate-800 disabled:bg-slate-300"
              >
                {loginLoading ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Signing In...
                  </>
                ) : (
                  "Sign In"
                )}
              </button>
            </form>
          </section>
        ) : (
          <>
            {isDevFallback && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                Running in local dev fallback mode (password:{" "}
                <code className="font-mono font-bold">admin123</code>). Set{" "}
                <code className="font-mono font-bold">ADMIN_PASSWORD</code> and{" "}
                <code className="font-mono font-bold">DATABASE_URL</code> before deploying to Vercel.
              </div>
            )}

            {statusBanner && (
              <div
                className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm font-medium ${
                  statusBanner.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-red-200 bg-red-50 text-red-900"
                }`}
              >
                {statusBanner.type === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                )}
                <span>{statusBanner.text}</span>
              </div>
            )}

            {/* Lightweight Lookup Analytics Strip */}
            <section className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-2xs">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <BarChart3 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Total Seat Lookups Today</span>
                </div>
                <p className="mt-1 text-xl font-extrabold text-slate-900">
                  {summary?.lookupsToday ?? 0}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-2xs">
                <p className="text-[11px] font-semibold text-slate-500">
                  Active Rooms
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-900">
                  {summary?.totalRooms ?? 0}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-2xs">
                <p className="text-[11px] font-semibold text-slate-500">
                  Seats Published
                </p>
                <p className="mt-1 text-xl font-extrabold text-emerald-700">
                  {summary?.totalStudents ?? 0}
                </p>
              </div>
            </section>

            {/* Seat Release Window (IST) Control Card */}
            <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Seat Release Window (IST)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Controls when students can see room &amp; desk details
                    </p>
                  </div>
                </div>

                {istClockText && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700">
                    IST: {istClockText}
                  </span>
                )}
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {RELEASE_OPTIONS.map((opt) => {
                  const active = releaseWindowMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      disabled={savingWindowMode}
                      onClick={() => handleReleaseWindowChange(opt.mode)}
                      className={`rounded-2xl border p-3 text-left transition ${
                        active
                          ? opt.mode === "always"
                            ? "border-amber-400 bg-amber-50 ring-2 ring-amber-200"
                            : "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200"
                          : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                      }`}
                    >
                      <p
                        className={`text-xs font-extrabold ${
                          active
                            ? opt.mode === "always"
                              ? "text-amber-900"
                              : "text-emerald-900"
                            : "text-slate-800"
                        }`}
                      >
                        {opt.label}
                      </p>
                      <p className="mt-1 text-[11px] leading-snug text-slate-600">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 1. Smartphone PDF Upload Card */}
            <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Upload Seating Plan PDF
                  </h2>
                  <p className="text-xs text-slate-500">
                    Tap below to pick a PDF from Downloads or WhatsApp Documents
                  </p>
                </div>
              </div>

              <input
                ref={fileInputRef}
                id="pdf-upload-input"
                type="file"
                accept="application/pdf"
                onChange={handleFileChange}
                className="sr-only"
              />

              <label
                htmlFor="pdf-upload-input"
                className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${
                  parsing
                    ? "border-emerald-300 bg-emerald-50/50"
                    : "border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/40"
                }`}
              >
                {parsing ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
                    <p className="mt-2 text-sm font-bold text-slate-800">
                      Parsing {selectedFileName}...
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Extracting rooms, rows, branches &amp; desk positions
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                      <FileText className="h-6 w-6" />
                    </div>
                    <span className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-xs">
                      Select PDF File
                    </span>
                    <span className="mt-2 text-xs text-slate-500">
                      Supports multi-page seating PDFs (`.pdf`)
                    </span>
                  </>
                )}
              </label>

              {parseError && (
                <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div>
                    <p className="font-bold">Could Not Parse PDF</p>
                    <p className="mt-0.5">{parseError}</p>
                  </div>
                </div>
              )}

              {/* Live Parsing Preview */}
              {parsedPreview && (
                <div className="mt-5 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Live Parsing Preview
                      </p>
                      <h3 className="text-sm font-bold text-slate-900">
                        {parsedPreview.examTitle}
                      </h3>
                    </div>
                    <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                      {parsedPreview.totalStudents} Students Parsed
                    </span>
                  </div>

                  {/* Quick Stats */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-lg font-extrabold text-slate-900">
                        {parsedPreview.rooms.length}
                      </p>
                      <p className="text-[11px] text-slate-500">Rooms Found</p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-lg font-extrabold text-emerald-600">
                        {parsedPreview.totalStudents}
                      </p>
                      <p className="text-[11px] text-slate-500">Total Seats</p>
                    </div>
                    <div className="rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-lg font-extrabold text-slate-900">
                        {parsedPreview.seats.filter((s) => s.isName).length}
                      </p>
                      <p className="text-[11px] text-slate-500">Name Entries</p>
                    </div>
                  </div>

                  {parsedPreview.warnings.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <p className="font-bold">Parser Warnings:</p>
                      <ul className="mt-1 list-disc pl-4">
                        {parsedPreview.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Rooms Found Chips */}
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-600">
                      Rooms Detected ({parsedPreview.rooms.length}):
                    </p>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {parsedPreview.rooms.map((r) => (
                        <span
                          key={r.pageNumber}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                        >
                          {r.roomNumber}{" "}
                          <span className="font-bold text-emerald-700">
                            ({r.studentCount})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Sample Parsed Rows */}
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-600">
                      Sample Parsed Rows:
                    </p>
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="px-2.5 py-2">Enrollment / Name</th>
                            <th className="px-2.5 py-2">Room</th>
                            <th className="px-2.5 py-2">Position</th>
                            <th className="px-2.5 py-2">Branch</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {previewSamples.map((s) => (
                            <tr key={s.id}>
                              <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                                {s.displayValue}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-700">
                                {s.roomNumber}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-700">
                                {s.rowLabel} &bull; {s.columnPosition} &bull; #{s.deskNumber}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-600">
                                {s.branch}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Publish Buttons */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={publishing !== null}
                      onClick={() => handlePublish("replace")}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition active:scale-[0.99] hover:bg-emerald-700 disabled:bg-slate-300"
                    >
                      {publishing === "replace" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4" />
                      )}
                      Publish Live (Replace All)
                    </button>

                    <button
                      type="button"
                      disabled={publishing !== null}
                      onClick={() => handlePublish("append")}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 shadow-2xs transition active:scale-[0.99] hover:bg-slate-50 disabled:bg-slate-100"
                    >
                      {publishing === "append" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <PlusCircle className="h-4 w-4 text-emerald-600" />
                      )}
                      Add Shift / Exam
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 2. Live Database Status Card */}
            <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    <Database className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Live Published Data
                    </h2>
                    <p className="text-xs text-slate-500">
                      Storage:{" "}
                      <span className="font-semibold text-slate-700">
                        {summary ? BACKEND_LABEL[summary.backend] : "Checking..."}
                      </span>
                    </p>
                  </div>
                </div>

                {summary && summary.totalStudents > 0 && !confirmClear && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear All Data
                  </button>
                )}
              </div>

              {summaryError && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {summaryError}
                </div>
              )}

              {summary?.backend === "unconfigured" && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  Persistent storage is not configured. Add{" "}
                  <code className="font-mono font-bold">DATABASE_URL</code> (Supabase) or{" "}
                  <code className="font-mono font-bold">UPSTASH_REDIS_REST_URL</code> +{" "}
                  <code className="font-mono font-bold">UPSTASH_REDIS_REST_TOKEN</code> in Vercel.
                </div>
              )}

              {confirmClear && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5">
                  <p className="text-xs font-semibold text-red-900">
                    Delete all {summary?.totalStudents} published student seats?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={clearing}
                      onClick={handleClearAll}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:bg-red-300"
                    >
                      {clearing ? "Clearing..." : "Yes, Clear All"}
                    </button>
                  </div>
                </div>
              )}

              {summary && summary.datasets.length > 0 ? (
                <div className="mt-4 space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      <strong className="text-slate-800">
                        {summary.datasets.length}
                      </strong>{" "}
                      active {summary.datasets.length === 1 ? "shift" : "shifts"}
                    </span>
                    <span>
                      <strong className="text-slate-800">
                        {summary.totalRooms}
                      </strong>{" "}
                      rooms &bull;{" "}
                      <strong className="text-emerald-700">
                        {summary.totalStudents}
                      </strong>{" "}
                      seats live
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {summary.datasets.map((ds) => {
                      const isConfirming = confirmDeleteShiftId === ds.examId;
                      const isDeleting = deletingShiftId === ds.examId;

                      return (
                        <div
                          key={ds.examId}
                          className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2.5">
                            <div className="flex min-w-0 items-start gap-2.5">
                              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900">
                                  {ds.examTitle}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                                  {ds.date && (
                                    <span className="font-medium">
                                      Date: {ds.date}
                                    </span>
                                  )}
                                  {ds.time && (
                                    <span className="font-medium">
                                      Time: {ds.time}
                                    </span>
                                  )}
                                  <span className="rounded-md bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200">
                                    {ds.totalPages} rooms &bull; {ds.totalStudents}{" "}
                                    seats
                                  </span>
                                </div>
                                <p className="mt-1 truncate text-[11px] text-slate-400">
                                  File: {ds.sourceFilename}
                                </p>
                              </div>
                            </div>

                            {!isConfirming ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteShiftId(ds.examId)
                                }
                                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete Shift
                              </button>
                            ) : (
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteShiftId(null)}
                                  className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-300"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() =>
                                    handleDeleteShift(ds.examId, ds.examTitle)
                                  }
                                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700 disabled:bg-red-300"
                                >
                                  {isDeleting ? "Deleting..." : "Confirm"}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Admin Room Inspector */}
                  {roomList.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
                      <label
                        htmlFor="admin-room-inspector"
                        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                      >
                        <Building2 className="h-4 w-4 text-emerald-600" />
                        Inspect Room Seating ({roomList.length} rooms)
                      </label>

                      <select
                        id="admin-room-inspector"
                        value={selectedRoomKey}
                        onChange={(e) => handleInspectRoomChange(e.target.value)}
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="">
                          Select a room to inspect full seating table...
                        </option>
                        {roomList.map((r) => (
                          <option
                            key={`${r.examId}::${r.pageNumber}`}
                            value={`${r.examId}::${r.pageNumber}`}
                          >
                            {r.roomNumber} ({r.studentCount} seats) — Page{" "}
                            {r.pageNumber} • {r.examTitle}
                          </option>
                        ))}
                      </select>

                      {inspectLoading && (
                        <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                          Loading room seating grid...
                        </div>
                      )}

                      {!inspectLoading && inspectedRoom && (
                        <div className="mt-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-white">
                            <div>
                              <p className="text-sm font-bold">
                                {inspectedRoom.room.roomNumber}
                              </p>
                              <p className="text-[11px] text-slate-300">
                                {inspectedRoom.room.date} •{" "}
                                {inspectedRoom.room.time}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {getRoomLocationHint(
                                inspectedRoom.room.roomNumber
                              ) && (
                                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                                  {getRoomLocationHint(
                                    inspectedRoom.room.roomNumber
                                  )}
                                </span>
                              )}
                              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold">
                                {inspectedRoom.room.studentCount} students
                              </span>
                            </div>
                          </div>

                          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                            <table className="w-full border-collapse text-left text-[11px]">
                              <thead>
                                <tr className="bg-slate-100 text-slate-700">
                                  <th className="border-b border-r border-slate-200 px-2 py-1.5 font-bold">
                                    Desk
                                  </th>
                                  {inspectedRoom.room.rows.map((row) => (
                                    <th
                                      key={row.rowIndex}
                                      colSpan={row.subColumns.length}
                                      className="border-b border-r border-slate-200 px-2 py-1.5 text-center font-extrabold last:border-r-0"
                                    >
                                      {row.rowLabel}
                                    </th>
                                  ))}
                                </tr>
                                <tr className="bg-slate-50 text-[10px] text-slate-600">
                                  <th className="border-b border-r border-slate-200 px-2 py-1">
                                    #
                                  </th>
                                  {inspectedRoom.room.rows.flatMap((row) =>
                                    row.subColumns.map((sc) => (
                                      <th
                                        key={`${row.rowIndex}-${sc.subColumnIndex}`}
                                        className="border-b border-r border-slate-200 px-2 py-1 text-center font-semibold last:border-r-0"
                                      >
                                        {sc.branch}
                                      </th>
                                    ))
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                {Array.from(
                                  { length: inspectedRoom.room.maxDesks },
                                  (_, idx) => idx + 1
                                ).map((deskNum) => (
                                  <tr
                                    key={deskNum}
                                    className="even:bg-slate-50/50"
                                  >
                                    <td className="border-b border-r border-slate-100 px-2 py-1.5 text-center font-bold text-slate-500">
                                      {deskNum}
                                    </td>
                                    {inspectedRoom.room.rows.flatMap((row) =>
                                      row.subColumns.map((sc) => {
                                        const match = inspectedRoom.seats.find(
                                          (s) =>
                                            s.rowIndex === row.rowIndex &&
                                            s.subColumnIndex ===
                                              sc.subColumnIndex &&
                                            s.deskNumber === deskNum
                                        );
                                        return (
                                          <td
                                            key={`${row.rowIndex}-${sc.subColumnIndex}-${deskNum}`}
                                            className={`border-b border-r border-slate-100 px-2 py-1.5 text-center whitespace-nowrap last:border-r-0 ${
                                              match
                                                ? match.isName
                                                  ? "font-semibold text-indigo-800"
                                                  : "font-mono font-medium text-slate-900"
                                                : "text-slate-300"
                                            }`}
                                          >
                                            {match ? match.displayValue : "—"}
                                          </td>
                                        );
                                      })
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-4 rounded-2xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
                  No seating plans published yet. Upload a PDF above to go live.
                </p>
              )}
            </section>

            {/* 3. Built-in QR Code Poster Generator */}
            <QrPosterCard examTitle={summary?.datasets[0]?.examTitle} />

            {/* 4. Change Admin Password (Collapsed by Default) */}
            {!isChangePwPanelOpen ? (
              <div className="space-y-2">
                {changePwMessage?.type === "success" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                    {changePwMessage.text}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setChangePwMessage(null);
                    setIsChangePwPanelOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                      <KeyRound className="h-4 w-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-slate-800">
                        Change Admin Password
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Update login password without editing Vercel
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              </div>
            ) : (
              <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                      <ShieldAlert className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Change Admin Password
                      </h2>
                      <p className="text-xs text-slate-500">
                        Update your login password directly without editing Vercel
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowChangePw((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {showChangePw ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Show
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={closeChangePwPanel}
                      aria-label="Close Change Password"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
                  <div>
                    <label
                      htmlFor="current-pw"
                      className="block text-xs font-semibold text-slate-600"
                    >
                      Current Password
                    </label>
                    <input
                      id="current-pw"
                      type={showChangePw ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      autoComplete="current-password"
                      required
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="new-pw"
                        className="block text-xs font-semibold text-slate-600"
                      >
                        New Password
                      </label>
                      <input
                        id="new-pw"
                        type={showChangePw ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        autoComplete="new-password"
                        minLength={6}
                        required
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="confirm-pw"
                        className="block text-xs font-semibold text-slate-600"
                      >
                        Confirm New Password
                      </label>
                      <input
                        id="confirm-pw"
                        type={showChangePw ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        autoComplete="new-password"
                        minLength={6}
                        required
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {changePwMessage && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                        changePwMessage.type === "success"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                          : "border-red-200 bg-red-50 text-red-800"
                      }`}
                    >
                      {changePwMessage.text}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={closeChangePwPanel}
                      className="flex min-h-[46px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={changingPw}
                      className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition active:scale-[0.99] hover:bg-slate-800 disabled:bg-slate-300 sm:col-span-2"
                    >
                      {changingPw ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Updating Password...
                        </>
                      ) : (
                        <>
                          <Lock className="h-4 w-4 text-emerald-400" />
                          Update Password
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </section>
            )}
          </>
        )}
      </main>

      <UniversityFooter maxWidthClass="max-w-2xl" />
    </div>
  );
}
