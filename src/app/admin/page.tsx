"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { importCelebrities, getAdminStats, startFullSync, getSyncStatus, cancelSyncAction, retryFailed, resetSuspiciousSyncs } from "@/app/actions/admin";
import { verifyAdminPassword } from "@/app/actions/auth";
import { cleanupStaleRooms } from "@/app/actions/cleanup";
import type { ImportResult, AdminStats, ResetSuspiciousResult } from "@/app/actions/admin";
import type { SyncProgress } from "@/lib/tmdb";

// ── Stat Card ──────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  color = "text-text-primary",
  icon,
}: {
  label: string;
  value: number | string;
  color?: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border-subtle bg-bg-elevated/60 px-4 py-4 backdrop-blur-sm">
      <div className="mb-2 flex items-center gap-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-text-muted">
          {icon}
        </div>
        <span className="text-xs font-semibold text-text-muted">{label}</span>
      </div>
      <span className={`text-2xl font-black tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function AdminPage() {
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  useEffect(() => {
    const stored = sessionStorage.getItem("admin_auth");
    if (stored === "1") setAuthenticated(true);
    setAuthLoading(false);
  }, []);

  const handleLogin = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthSubmitting(true);
      setAuthError(false);
      const ok = await verifyAdminPassword(password);
      if (ok) {
        sessionStorage.setItem("admin_auth", "1");
        setAuthenticated(true);
      } else {
        setAuthError(true);
      }
      setAuthSubmitting(false);
    },
    [password]
  );

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<{ deleted: number; errors: string[] } | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncRunning, setSyncRunning] = useState(false);
  const syncPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [resetRunning, setResetRunning] = useState(false);
  const [resetResult, setResetResult] = useState<ResetSuspiciousResult | null>(null);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const s = await getAdminStats();
      setStats(s);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const processFiles = useCallback(
    async (files: FileList | File[]) => {
      if (importing) return;
      setImporting(true);
      setImportResult(null);

      const combinedResult: ImportResult = {
        totalRows: 0,
        imported: 0,
        duplicatesSkipped: 0,
        errors: [],
      };

      for (const file of Array.from(files)) {
        if (!file.name.endsWith(".csv")) {
          combinedResult.errors.push(`Skipping ${file.name}: not a CSV file`);
          continue;
        }

        try {
          const content = await file.text();
          const result = await importCelebrities(content);
          combinedResult.totalRows += result.totalRows;
          combinedResult.imported += result.imported;
          combinedResult.duplicatesSkipped += result.duplicatesSkipped;
          combinedResult.errors.push(...result.errors);
        } catch (err) {
          combinedResult.errors.push(
            `Error processing ${file.name}: ${err instanceof Error ? err.message : "Unknown error"}`
          );
        }
      }

      setImportResult(combinedResult);
      setImporting(false);

      // Refresh stats after import
      if (combinedResult.imported > 0) {
        loadStats();
      }
    },
    [importing, loadStats]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files) processFiles(e.target.files);
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [processFiles]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (e.dataTransfer.files) processFiles(e.dataTransfer.files);
    },
    [processFiles]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setDragOver(false);
  }, []);

  const handleCleanup = useCallback(async () => {
    if (cleanupRunning) return;
    setCleanupRunning(true);
    setCleanupResult(null);
    try {
      const result = await cleanupStaleRooms();
      setCleanupResult(result);
    } finally {
      setCleanupRunning(false);
    }
  }, [cleanupRunning]);

  const pollSync = useCallback(() => {
    if (syncPollRef.current) clearInterval(syncPollRef.current);
    syncPollRef.current = setInterval(async () => {
      const status = await getSyncStatus();
      setSyncProgress(status);
      if (status.status !== "running") {
        if (syncPollRef.current) clearInterval(syncPollRef.current);
        syncPollRef.current = null;
        setSyncRunning(false);
        loadStats();
      }
    }, 2000);
  }, [loadStats]);

  const handleStartSync = useCallback(async () => {
    if (syncRunning) return;
    setSyncRunning(true);
    setSyncProgress(null);
    try {
      const { started, error } = await startFullSync();
      if (started) {
        pollSync();
      } else {
        setSyncRunning(false);
        if (error) setSyncProgress({ totalPeople: 0, processedPeople: 0, totalTitles: 0, newTitles: 0, updatedTitles: 0, personTitlesCreated: 0, succeeded: 0, failed: 1, errors: [error], currentPerson: "", status: "error" });
      }
    } catch {
      setSyncRunning(false);
    }
  }, [syncRunning, pollSync]);

  const handleStartForceSync = useCallback(async () => {
    if (syncRunning) return;
    setSyncRunning(true);
    setSyncProgress(null);
    try {
      const { started, error } = await startFullSync(true);
      if (started) {
        pollSync();
      } else {
        setSyncRunning(false);
        if (error) setSyncProgress({ totalPeople: 0, processedPeople: 0, totalTitles: 0, newTitles: 0, updatedTitles: 0, personTitlesCreated: 0, succeeded: 0, failed: 1, errors: [error], currentPerson: "", status: "error" });
      }
    } catch {
      setSyncRunning(false);
    }
  }, [syncRunning, pollSync]);

  const handleResetSuspiciousSyncs = useCallback(async () => {
    if (resetRunning || syncRunning) return;
    setResetRunning(true);
    setResetResult(null);
    try {
      const result = await resetSuspiciousSyncs();
      setResetResult(result);
      loadStats();
    } catch (err) {
      setResetResult({ reset: 0, names: [err instanceof Error ? err.message : "Reset failed"] });
    } finally {
      setResetRunning(false);
    }
  }, [resetRunning, syncRunning, loadStats]);

  const handleCancelSync = useCallback(async () => {
    await cancelSyncAction();
    if (syncPollRef.current) clearInterval(syncPollRef.current);
    syncPollRef.current = null;
    setSyncRunning(false);
    const status = await getSyncStatus();
    setSyncProgress(status);
    loadStats();
  }, [loadStats]);

  const handleRetrySync = useCallback(async () => {
    if (syncRunning) return;
    setSyncRunning(true);
    setSyncProgress(null);
    try {
      const { started, error } = await retryFailed();
      if (started) {
        pollSync();
      } else {
        setSyncRunning(false);
        if (error) setSyncProgress({ totalPeople: 0, processedPeople: 0, totalTitles: 0, newTitles: 0, updatedTitles: 0, personTitlesCreated: 0, succeeded: 0, failed: 1, errors: [error], currentPerson: "", status: "error" });
      }
    } catch {
      setSyncRunning(false);
    }
  }, [syncRunning, pollSync]);

  const handleCheckSync = useCallback(async () => {
    const status = await getSyncStatus();
    setSyncProgress(status);
    if (status.status === "running") {
      setSyncRunning(true);
      pollSync();
    }
  }, [pollSync]);

  useEffect(() => {
    handleCheckSync();
    return () => { if (syncPollRef.current) clearInterval(syncPollRef.current); };
  }, [handleCheckSync]);

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8 sm:py-12">
      {/* Background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 h-[400px] w-[400px] rounded-full bg-primary/15 blur-[140px]" />
        <div className="absolute -bottom-40 -right-40 h-[350px] w-[350px] rounded-full bg-accent/10 blur-[120px]" />
      </div>

      <div className="relative z-10 mx-auto max-w-2xl">
        {authLoading ? (
          <div className="flex min-h-[50vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-light border-t-transparent" />
          </div>
        ) : !authenticated ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center">
            <div className="mb-8 animate-slide-up text-center">
              <Link
                href="/"
                className="mb-4 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-text-muted transition-all hover:bg-white/5 hover:text-text-primary"
              >
                ← Back
              </Link>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary-light">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                  </svg>
                </div>
                <div>
                  <h1 className="text-2xl font-black tracking-tight text-text-primary">
                    Admin Access
                  </h1>
                  <p className="text-sm text-text-muted">
                    Enter password to continue
                  </p>
                </div>
              </div>
            </div>
            <form onSubmit={handleLogin} className="w-full max-w-xs animate-slide-up" style={{ animationDelay: "0.05s" }}>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Admin password"
                autoFocus
                className="mb-3 w-full rounded-xl border border-border-subtle bg-bg-elevated/60 px-4 py-3 text-center text-sm text-text-primary placeholder-text-muted backdrop-blur-sm focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30"
              />
              {authError && (
                <p className="mb-3 text-center text-xs text-danger">Incorrect password</p>
              )}
              <button
                type="submit"
                disabled={authSubmitting || !password}
                className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition-all hover:bg-primary/90 disabled:opacity-50"
              >
                {authSubmitting ? "Verifying..." : "Enter Dashboard"}
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="mb-8 animate-slide-up">
          <Link
            href="/"
            className="mb-4 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-text-muted transition-all hover:bg-white/5 hover:text-text-primary"
          >
            ← Back
          </Link>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary-light">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
              </svg>
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-text-primary">
                Admin Dashboard
              </h1>
              <p className="text-sm text-text-muted">
                Celebrity dataset management
              </p>
            </div>
          </div>
        </div>

        {/* ── Stats ── */}
        <section className="mb-8 animate-slide-up" style={{ animationDelay: "0.05s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5m.75-9l3-3 2.148 2.148A12.061 12.061 0 0116.5 7.605" />
            </svg>
            Dataset Overview
          </h2>

          {statsLoading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl border border-border-subtle bg-white/[0.02]" />
              ))}
            </div>
          ) : stats ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label="Total Celebrities"
                value={stats.totalCelebrities}
                color="text-primary-light"
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                  </svg>
                }
              />
              <StatCard
                label="Bollywood Actors"
                value={stats.bollywoodActors}
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                  </svg>
                }
              />
              <StatCard
                label="Bollywood Actresses"
                value={stats.bollywoodActresses}
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                  </svg>
                }
              />
              <StatCard
                label="Hollywood Actors"
                value={stats.hollywoodActors}
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                  </svg>
                }
              />
              <StatCard
                label="Hollywood Actresses"
                value={stats.hollywoodActresses}
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                  </svg>
                }
              />
              <StatCard
                label="Unsynced TMDb"
                value={stats.unsyncedProfiles}
                color="text-secondary"
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
                  </svg>
                }
              />
              <StatCard
                label="Synced TMDb"
                value={stats.syncedProfiles}
                color="text-neon"
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                }
              />
              <StatCard
                label="Total Titles"
                value={stats.totalTitles}
                color="text-primary-light"
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.375 19.5h10.125m-10.125 0a3.375 3.375 0 01-3.375-3.375M19.5 15.75h-10.125m10.125 0a3.375 3.375 0 003.375-3.375m-13.5 0V6.375m0 0A3.375 3.375 0 019 3h7.5a3.375 3.375 0 013.375 3.375m0 0V19.5m-13.5 0h13.5" />
                  </svg>
                }
              />
              <StatCard
                label="Credits in DB"
                value={stats.totalPersonTitles}
                color="text-secondary"
                icon={
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m9.86-4.263a4.5 4.5 0 00-6.364-6.364L5.25 8.25M13.19 8.688l-3.536 3.536m5.02 0l3.536-3.536" />
                  </svg>
                }
              />
            </div>
          ) : null}
        </section>

        {/* ── Import CSV ── */}
        <section className="mb-8 animate-slide-up" style={{ animationDelay: "0.1s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            Import Celebrity Dataset
          </h2>

          {/* Drop zone */}
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className={`group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all duration-300 ${
              dragOver
                ? "border-primary bg-primary/5 shadow-[0_0_30px_rgba(124,58,237,0.15)]"
                : "border-border-subtle hover:border-primary/40 hover:bg-white/[0.02]"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-2xl transition-colors ${
                  dragOver ? "bg-primary/20 text-primary-light" : "bg-white/5 text-text-muted group-hover:bg-primary/10 group-hover:text-primary-light"
                }`}
              >
                {importing ? (
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-light border-t-transparent" />
                ) : (
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m6.75 12l-3-3m0 0l-3 3m3-3v6m-1.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  {importing
                    ? "Importing..."
                    : dragOver
                      ? "Drop CSV files here"
                      : "Click to upload or drag & drop"}
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  Accepts one or more .csv files with columns: name, gender, industry
                </p>
              </div>
            </div>
          </div>

          {/* Import Result */}
          {importResult && (
            <div
              className="mt-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 p-5 backdrop-blur-sm"
              style={{ animation: "slide-up 0.4s ease-out both" }}
            >
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-text-primary">
                {importResult.errors.length === 0 ? (
                  <span className="text-neon">Import Complete</span>
                ) : (
                  <span className="text-secondary">Import Complete with Errors</span>
                )}
              </h3>

              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-xl bg-white/[0.03] px-4 py-2.5">
                  <span className="text-xs text-text-muted">Total rows processed</span>
                  <span className="text-sm font-bold tabular-nums text-text-primary">{importResult.totalRows}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-neon/5 px-4 py-2.5">
                  <span className="flex items-center gap-1.5 text-xs text-neon/80">
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                    Imported
                  </span>
                  <span className="text-sm font-bold tabular-nums text-neon">{importResult.imported}</span>
                </div>
                {importResult.duplicatesSkipped > 0 && (
                  <div className="flex items-center justify-between rounded-xl bg-secondary/5 px-4 py-2.5">
                    <span className="flex items-center gap-1.5 text-xs text-secondary/80">
                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                      </svg>
                      Duplicates skipped
                    </span>
                    <span className="text-sm font-bold tabular-nums text-secondary">{importResult.duplicatesSkipped}</span>
                  </div>
                )}
                {importResult.errors.length > 0 && (
                  <div className="rounded-xl bg-danger/5 px-4 py-2.5">
                    <div className="flex items-center gap-1.5 text-xs text-danger/80">
                      <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866 1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                      </svg>
                      Errors ({importResult.errors.length})
                    </div>
                    <ul className="mt-2 space-y-1">
                      {importResult.errors.map((err, i) => (
                        <li key={i} className="text-[11px] leading-relaxed text-danger/70">
                          {err}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* ── CSV Format Info ── */}
        <section className="animate-slide-up" style={{ animationDelay: "0.15s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
            </svg>
            Expected CSV Format
          </h2>
          <div className="rounded-2xl border border-border-subtle bg-bg-elevated/40 p-5 backdrop-blur-sm">
            <div className="mb-3 overflow-x-auto">
              <pre className="text-xs text-text-secondary">
{`actor_name,gender,industry
Aamir Khan,Male,Bollywood
Alia Bhatt,female,Bollywood
Leonardo DiCaprio,Male,Hollywood`}
              </pre>
            </div>
            <ul className="space-y-1.5 text-xs text-text-muted">
              <li>Required columns: <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">actor_name</code> (or <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">name</code>), <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">gender</code>, <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">industry</code></li>
              <li>Gender values: <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">male</code> / <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">female</code> (case-insensitive)</li>
              <li>Industry values: <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">bollywood</code> / <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-text-secondary">hollywood</code> (case-insensitive)</li>
              <li>Duplicates (same name) are automatically skipped</li>
            </ul>
          </div>
        </section>
        {/* ── Room Cleanup ── */}
        {/* ── Build Movie Database ── */}
        <section className="mt-8 animate-slide-up" style={{ animationDelay: "0.18s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
            </svg>
            Build Movie Database
          </h2>
          <div className="rounded-2xl border border-border-subtle bg-bg-elevated/40 p-5 backdrop-blur-sm">
            <p className="mb-4 text-sm text-text-secondary">
              Sync all celebrity filmographies from TMDb into the local database.
              This is required for gameplay — answers are validated against local titles, not live TMDb.
              The first sync may take several minutes depending on your celebrity count.
            </p>

            {/* Action buttons */}
            <div className="flex flex-wrap gap-3 mb-4">
              {!syncRunning ? (
                <>
                  <button
                    onClick={handleStartSync}
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white transition-all hover:bg-primary/90"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
                    </svg>
                    Start Full Sync
                  </button>
                  <button
                    onClick={handleStartForceSync}
                    className="inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm font-bold text-primary-light transition-all hover:bg-primary/20 hover:border-primary/60"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5L7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5" />
                    </svg>
                    Force Full Sync
                  </button>
                  <button
                    onClick={handleRetrySync}
                    className="inline-flex items-center gap-2 rounded-xl border border-secondary/30 bg-secondary/10 px-4 py-2.5 text-sm font-bold text-secondary transition-all hover:bg-secondary/20 hover:border-secondary/50"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
                    </svg>
                    Retry Failed Only
                  </button>
                  <button
                    onClick={handleResetSuspiciousSyncs}
                    disabled={resetRunning || syncRunning}
                    className="inline-flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm font-bold text-danger transition-all hover:bg-danger/20 hover:border-danger/50 disabled:opacity-50"
                  >
                    {resetRunning ? (
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-danger/30 border-t-danger" />
                    ) : (
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    )}
                    {resetRunning ? "Resetting..." : "Reset Suspicious Syncs"}
                  </button>
                  <button
                    onClick={handleCheckSync}
                    className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-white/5 px-4 py-2.5 text-sm font-bold text-text-secondary transition-all hover:bg-white/10"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    Check Status
                  </button>
                </>
              ) : (
                <button
                  onClick={handleCancelSync}
                  className="inline-flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm font-bold text-danger transition-all hover:bg-danger/20 hover:border-danger/50"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  Cancel Sync
                </button>
              )}
            </div>

            {/* Reset result */}
            {resetResult && (
              <div className="mb-4 rounded-xl bg-white/[0.03] px-4 py-3">
                {resetResult.reset > 0 ? (
                  <p className="text-sm text-secondary">
                    Reset {resetResult.reset} suspicious sync record{resetResult.reset !== 1 ? "s" : ""} to pending
                    (cleared last_synced). They will be re-synced.
                  </p>
                ) : (
                  <p className="text-sm text-text-muted">
                    No suspicious sync records found.
                  </p>
                )}
                {resetResult.names.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {resetResult.names.map((name, i) => (
                      <li key={i} className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-text-secondary">
                        {name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Progress display */}
            {syncProgress && syncProgress.status !== "idle" && (
              <div className="rounded-xl bg-white/[0.03] px-4 py-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-text-muted">
                    {syncProgress.status === "running"
                      ? `Syncing: ${syncProgress.currentPerson}`
                      : syncProgress.status === "completed"
                        ? "Sync completed"
                        : syncProgress.status === "cancelled"
                          ? "Sync cancelled"
                          : syncProgress.status === "error"
                            ? "Sync error"
                            : ""}
                  </span>
                  {syncProgress.status === "running" && (
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-light/30 border-t-primary-light" />
                  )}
                </div>
                {syncProgress.totalPeople > 0 && (
                  <div className="mb-2">
                    <div className="flex items-center justify-between text-xs text-text-muted mb-1">
                      <span>{syncProgress.processedPeople} / {syncProgress.totalPeople} celebrities</span>
                      <span>{Math.round((syncProgress.processedPeople / syncProgress.totalPeople) * 100)}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-accent transition-all duration-500"
                        style={{ width: `${(syncProgress.processedPeople / syncProgress.totalPeople) * 100}%` }}
                      />
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2">
                    <span className="text-text-muted">New titles: </span>
                    <span className="font-bold text-neon">{syncProgress.newTitles}</span>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2">
                    <span className="text-text-muted">Credits added: </span>
                    <span className="font-bold text-primary-light">{syncProgress.personTitlesCreated}</span>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2">
                    <span className="text-text-muted">Completed: </span>
                    <span className="font-bold text-neon">{syncProgress.succeeded}</span>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] px-3 py-2">
                    <span className="text-text-muted">Failed: </span>
                    <span className="font-bold text-danger">{syncProgress.failed}</span>
                  </div>
                  {typeof syncProgress.skippedCompleted === "number" && syncProgress.skippedCompleted > 0 && (
                    <div className="rounded-lg bg-white/[0.03] px-3 py-2">
                      <span className="text-text-muted">Skipped ({"<24h"}): </span>
                      <span className="font-bold text-text-secondary">{syncProgress.skippedCompleted}</span>
                    </div>
                  )}
                </div>
                {syncProgress.errors.length > 0 && (
                  <div className="mt-2 rounded-lg bg-danger/5 px-3 py-2">
                    <p className="text-xs font-semibold text-danger/80">
                      Errors ({syncProgress.errors.length})
                    </p>
                    <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                      {syncProgress.errors.slice(0, 20).map((err, i) => (
                        <li key={i} className="text-[11px] leading-relaxed text-danger/60">{err}</li>
                      ))}
                      {syncProgress.errors.length > 20 && (
                        <li className="text-[11px] text-danger/40">...and {syncProgress.errors.length - 20} more</li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ── Room Cleanup ── */}
        <section className="mt-8 animate-slide-up" style={{ animationDelay: "0.2s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
            </svg>
            Room Cleanup
          </h2>
          <div className="rounded-2xl border border-border-subtle bg-bg-elevated/40 p-5 backdrop-blur-sm">
            <p className="mb-4 text-sm text-text-secondary">
              Removes stale rooms older than 24 hours in &quot;waiting&quot; or &quot;finished&quot; status.
              Active games are preserved.
            </p>
            <button
              onClick={handleCleanup}
              disabled={cleanupRunning}
              className="inline-flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm font-bold text-danger transition-all hover:bg-danger/20 hover:border-danger/50 disabled:opacity-50"
            >
              {cleanupRunning ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-danger/30 border-t-danger" />
              ) : (
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                </svg>
              )}
              {cleanupRunning ? "Cleaning..." : "Clean Up Stale Rooms"}
            </button>
            {cleanupResult && (
              <div className="mt-3 rounded-xl bg-white/[0.03] px-4 py-3">
                {cleanupResult.deleted > 0 ? (
                  <p className="text-sm text-neon">
                    Deleted {cleanupResult.deleted} stale room{cleanupResult.deleted !== 1 ? "s" : ""}.
                  </p>
                ) : (
                  <p className="text-sm text-text-muted">No stale rooms found.</p>
                )}
                {cleanupResult.errors.length > 0 && (
                  <p className="mt-1 text-xs text-danger">{cleanupResult.errors.join(", ")}</p>
                )}
              </div>
            )}
          </div>
        </section>
          </>
        )}
      </div>
    </div>
  );
}
