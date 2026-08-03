"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";

// ── Production Guard ────────────────────────────────────────────────────────

const isDev = process.env.NODE_ENV === "development";

// ── Types ───────────────────────────────────────────────────────────────────

type Status = "pending" | "running" | "pass" | "fail" | "warn";

interface CheckResult {
  status: Status;
  label: string;
  detail: string;
  fix?: string;
  latencyMs?: number;
}

interface TableCount {
  name: string;
  count: number | null;
  error: string | null;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const TABLES = [
  "people",
  "titles",
  "person_titles",
  "rooms",
  "room_players",
  "rounds",
  "submissions",
] as const;

const ENV_VARS = [
  { key: "NEXT_PUBLIC_SUPABASE_URL", required: true },
  { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", required: true },
] as const;

function fmtMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;
}

function statusColor(s: Status): string {
  switch (s) {
    case "pass":
      return "text-success";
    case "fail":
      return "text-danger";
    case "warn":
      return "text-secondary";
    case "running":
      return "text-primary-light";
    default:
      return "text-text-muted";
  }
}

function statusIcon(s: Status): string {
  switch (s) {
    case "pass":
      return "\u2713";
    case "fail":
      return "\u2717";
    case "warn":
      return "\u26A0";
    case "running":
      return "\u25CB";
    default:
      return "\u2014";
  }
}

function statusBg(s: Status): string {
  switch (s) {
    case "pass":
      return "bg-success/10 border-success/20";
    case "fail":
      return "bg-danger/10 border-danger/20";
    case "warn":
      return "bg-secondary/10 border-secondary/20";
    case "running":
      return "bg-primary/10 border-primary/20";
    default:
      return "bg-white/[0.02] border-border-subtle";
  }
}

// ── Check Row ───────────────────────────────────────────────────────────────

function CheckRow({ check }: { check: CheckResult }) {
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 transition-all duration-300 ${statusBg(check.status)}`}
    >
      <span
        className={`mt-0.5 shrink-0 text-base font-bold ${statusColor(check.status)} ${
          check.status === "running" ? "animate-pulse" : ""
        }`}
      >
        {statusIcon(check.status)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-text-primary">{check.label}</span>
          {check.latencyMs != null && check.status === "pass" && (
            <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-text-muted">
              {fmtMs(check.latencyMs)}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{check.detail}</p>
        {check.fix && (
          <div className="mt-2 rounded-lg bg-danger/5 px-3 py-2 text-[11px] leading-relaxed text-danger/80">
            <span className="font-bold text-danger">Fix:</span> {check.fix}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Table Count Row ─────────────────────────────────────────────────────────

function TableRow({ t }: { t: TableCount }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-white/[0.02] px-4 py-2.5">
      <div className="flex items-center gap-2.5">
        <span
          className={`h-2 w-2 rounded-full ${t.error ? "bg-danger" : t.count === 0 ? "bg-secondary" : "bg-success"}`}
        />
        <span className="text-sm font-medium text-text-primary">{t.name}</span>
      </div>
      {t.error ? (
        <span className="text-xs text-danger">{t.error}</span>
      ) : (
        <span className="text-sm font-bold tabular-nums text-text-secondary">{t.count}</span>
      )}
    </div>
  );
}

// ── Access Denied ───────────────────────────────────────────────────────────

function AccessDenied() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="text-center">
        <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/15 text-danger">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
          </svg>
        </div>
        <h1 className="mb-2 text-xl font-black text-text-primary">Access Denied</h1>
        <p className="text-sm text-text-muted">This page is only available during development.</p>
      </div>
    </div>
  );
}

// ── Health Check (actual logic) ─────────────────────────────────────────────

function HealthCheck() {
  const [envChecks, setEnvChecks] = useState<CheckResult[]>([]);
  const [connCheck, setConnCheck] = useState<CheckResult>({
    status: "pending",
    label: "Database Connection",
    detail: "Waiting to run\u2026",
  });
  const [rtCheck, setRtCheck] = useState<CheckResult>({
    status: "pending",
    label: "Realtime Connection",
    detail: "Waiting to run\u2026",
  });
  const [tables, setTables] = useState<TableCount[]>([]);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState<number | null>(null);

  const runChecks = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setElapsed(null);
    const t0 = performance.now();

    // ── 1. Environment Variables ──
    const envResults: CheckResult[] = ENV_VARS.map((v) => {
      const val = process.env[v.key];
      if (!val) {
        return {
          status: "fail" as Status,
          label: v.key,
          detail: "Environment variable is not set.",
          fix: `Add "${v.key}=your_value" to .env.local and restart the dev server.`,
        };
      }
      if (v.key === "NEXT_PUBLIC_SUPABASE_URL" && !val.startsWith("https://")) {
        return {
          status: "fail" as Status,
          label: v.key,
          detail: `Value "${val.slice(0, 40)}${val.length > 40 ? "\u2026" : ""}" does not look like a Supabase URL.`,
          fix: "The URL should start with https:// and end with .supabase.co",
        };
      }
      if (v.key === "NEXT_PUBLIC_SUPABASE_URL" && val.includes("/rest/v1/")) {
        return {
          status: "warn" as Status,
          label: v.key,
          detail: `URL contains "/rest/v1/" which is not needed.`,
          fix: 'Remove the "/rest/v1/" suffix. The URL should be just "https://your-project.supabase.co".',
        };
      }
      if (v.key === "NEXT_PUBLIC_SUPABASE_ANON_KEY" && val.split(".").length < 3) {
        return {
          status: "fail" as Status,
          label: v.key,
          detail: "Key does not look like a valid JWT.",
          fix: "Copy the full anon key from your Supabase project Settings > API.",
        };
      }
      return {
        status: "pass" as Status,
        label: v.key,
        detail: `Set to "${val.slice(0, 20)}\u2026${val.slice(-10)}"`,
      };
    });

    setEnvChecks(envResults);

    const envHasFatal = envResults.some((r) => r.status === "fail");
    if (envHasFatal) {
      setConnCheck({
        status: "fail",
        label: "Database Connection",
        detail: "Skipped \u2014 environment variables are invalid.",
        fix: "Fix the environment variable errors above first.",
      });
      setRtCheck({
        status: "fail",
        label: "Realtime Connection",
        detail: "Skipped \u2014 environment variables are invalid.",
        fix: "Fix the environment variable errors above first.",
      });
      setTables(TABLES.map((t) => ({ name: t, count: null, error: "Skipped" })));
      setRunning(false);
      setElapsed(performance.now() - t0);
      return;
    }

    // ── 2. Database Connectivity ──
    setConnCheck({ status: "running", label: "Database Connection", detail: "Querying Supabase\u2026" });

    const supabase = createClient();
    let dbOk = false;

    try {
      const start = performance.now();
      const { data, error } = await supabase.from("people").select("id").limit(1);
      const ms = performance.now() - start;

      if (error) {
        setConnCheck({
          status: "fail",
          label: "Database Connection",
          detail: `Supabase returned an error: ${error.message}`,
          latencyMs: ms,
          fix: error.code === "42P01"
            ? 'Table "people" does not exist. Run the migrations: supabase db push'
            : error.message.includes("relation")
              ? "One or more tables are missing. Run the migrations: supabase db push"
              : "Check your Supabase project status at https://supabase.com/dashboard and ensure the project is not paused.",
        });
      } else {
        dbOk = true;
        setConnCheck({
          status: "pass",
          label: "Database Connection",
          detail: `Successfully queried the database. ${data?.length ?? 0} row(s) returned from "people".`,
          latencyMs: ms,
        });
      }
    } catch (e) {
      setConnCheck({
        status: "fail",
        label: "Database Connection",
        detail: `Network error: ${e instanceof Error ? e.message : String(e)}`,
        fix: "Check your internet connection and ensure the Supabase URL is correct and reachable.",
      });
    }

    // ── 3. Table Record Counts ──
    const tableResults: TableCount[] = [];

    if (dbOk) {
      for (const tableName of TABLES) {
        try {
          const { count, error } = await supabase
            .from(tableName)
            .select("*", { count: "exact", head: true });

          if (error) {
            tableResults.push({
              name: tableName,
              count: null,
              error: error.code === "42P01" ? "Table does not exist" : error.message,
            });
          } else {
            tableResults.push({ name: tableName, count: count ?? 0, error: null });
          }
        } catch (e) {
          tableResults.push({
            name: tableName,
            count: null,
            error: e instanceof Error ? e.message : "Unknown error",
          });
        }
      }
    } else {
      for (const tableName of TABLES) {
        tableResults.push({ name: tableName, count: null, error: "Skipped" });
      }
    }
    setTables(tableResults);

    // ── 4. Realtime Connectivity ──
    setRtCheck({ status: "running", label: "Realtime Connection", detail: "Subscribing to a test channel\u2026" });

    try {
      const start = performance.now();
      const channel = supabase.channel(`health-check-${Date.now()}`);

      const rtResult = await new Promise<"ok" | "timeout">((resolve) => {
        const timeout = setTimeout(() => resolve("timeout"), 8000);

        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            clearTimeout(timeout);
            resolve("ok");
          }
        });
      });

      const ms = performance.now() - start;
      await supabase.removeChannel(channel);

      if (rtResult === "ok") {
        setRtCheck({
          status: "pass",
          label: "Realtime Connection",
          detail: "Successfully subscribed to a test channel. Realtime is operational.",
          latencyMs: ms,
        });
      } else {
        setRtCheck({
          status: "fail",
          label: "Realtime Connection",
          detail: "Timed out waiting for Realtime subscription to confirm.",
          latencyMs: ms,
          fix: "Ensure Realtime is enabled for your Supabase project. Go to Database > Replication and enable publication for the required tables.",
        });
      }
    } catch (e) {
      setRtCheck({
        status: "fail",
        label: "Realtime Connection",
        detail: `Realtime error: ${e instanceof Error ? e.message : String(e)}`,
        fix: "Check your Supabase project settings. Realtime must be enabled in the Dashboard under Database > Replication.",
      });
    }

    setRunning(false);
    setElapsed(performance.now() - t0);
  }, [running]);

  // Auto-run on mount
  useEffect(() => {
    runChecks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overallStatus =
    connCheck.status === "pass" && rtCheck.status === "pass"
      ? "pass"
      : connCheck.status === "fail" || rtCheck.status === "fail"
        ? "fail"
        : "pending";

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-8 sm:py-12">
      {/* Background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 h-[400px] w-[400px] rounded-full bg-primary/15 blur-[140px]" />
        <div className="absolute -bottom-40 -right-40 h-[350px] w-[350px] rounded-full bg-accent/10 blur-[120px]" />
      </div>

      <div className="relative z-10 mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-8 animate-slide-up">
          <div className="flex items-center gap-3 mb-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary-light">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-text-primary">
                Supabase Health Check
              </h1>
              <p className="text-sm text-text-muted">
                Dev-only diagnostic page &middot; not available in production
              </p>
            </div>
          </div>
        </div>

        {/* Overall Status Badge */}
        <div className="mb-6 animate-slide-up" style={{ animationDelay: "0.05s" }}>
          <div
            className={`flex items-center justify-between rounded-2xl border px-5 py-4 ${
              overallStatus === "pass"
                ? "border-success/20 bg-success/5"
                : overallStatus === "fail"
                  ? "border-danger/20 bg-danger/5"
                  : "border-border-subtle bg-white/[0.02]"
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-black ${
                  overallStatus === "pass"
                    ? "bg-success/20 text-success"
                    : overallStatus === "fail"
                      ? "bg-danger/20 text-danger"
                      : "bg-white/5 text-text-muted"
                }`}
              >
                {overallStatus === "pass" ? "\u2713" : overallStatus === "fail" ? "\u2717" : "\u2014"}
              </div>
              <div>
                <span className="text-sm font-bold text-text-primary">
                  {overallStatus === "pass"
                    ? "All systems operational"
                    : overallStatus === "fail"
                      ? "Issues detected"
                      : "Checks pending"}
                </span>
                {elapsed != null && (
                  <span className="ml-2 text-xs text-text-muted">
                    Completed in {fmtMs(elapsed)}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={runChecks}
              disabled={running}
              className="rounded-xl border border-border-subtle bg-white/5 px-4 py-2 text-xs font-bold text-text-secondary transition-all hover:border-border-default hover:bg-white/10 hover:text-text-primary disabled:opacity-40"
            >
              {running ? (
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-primary-light border-t-transparent" />
                  Running
                </span>
              ) : (
                "Re-run Checks"
              )}
            </button>
          </div>
        </div>

        {/* ── Environment Variables ── */}
        <section className="mb-6 animate-slide-up" style={{ animationDelay: "0.1s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 00-6.23.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5" />
            </svg>
            Environment Variables
          </h2>
          <div className="space-y-2">
            {envChecks.map((c) => (
              <CheckRow key={c.label} check={c} />
            ))}
            {envChecks.length === 0 && (
              <div className="rounded-xl border border-border-subtle bg-white/[0.02] px-4 py-3 text-xs text-text-muted">
                Waiting to run checks\u2026
              </div>
            )}
          </div>
        </section>

        {/* ── Connectivity ── */}
        <section className="mb-6 animate-slide-up" style={{ animationDelay: "0.15s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 14.25h13.5m-13.5 0a3 3 0 01-3-3m3 3a3 3 0 100 6h13.5a3 3 0 100-6m-16.5-3a3 3 0 013-3h13.5a3 3 0 013 3m-19.5 0a4.5 4.5 0 01.9-2.7L5.737 5.1a3.375 3.375 0 012.7-1.35h7.126c1.062 0 2.062.5 2.7 1.35l2.587 3.45a4.5 4.5 0 01.9 2.7m0 0a3 3 0 01-3 3m0 3h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008zm-3 6h.008v.008h-.008v-.008zm0-6h.008v.008h-.008v-.008z" />
            </svg>
            Connectivity
          </h2>
          <div className="space-y-2">
            <CheckRow check={connCheck} />
            <CheckRow check={rtCheck} />
          </div>
        </section>

        {/* ── Table Record Counts ── */}
        <section className="mb-8 animate-slide-up" style={{ animationDelay: "0.2s" }}>
          <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0112 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25m-17.25 0h7.5c.621 0 1.125.504 1.125 1.125M3.375 8.25c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125m17.25-3.75h-7.5c-.621 0-1.125.504-1.125 1.125m8.625-1.125c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125M12 10.875v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 10.875c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125M13.125 12h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125M20.625 12c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5M12 14.625v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 14.625c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125m0 0v.375" />
            </svg>
            Table Records
          </h2>

          {/* Summary */}
          {tables.length > 0 && tables.some((t) => t.count != null) && (
            <div className="mb-3 flex items-center gap-4 rounded-xl border border-border-subtle bg-white/[0.02] px-4 py-2.5">
              <span className="text-xs text-text-muted">Total records:</span>
              <span className="text-sm font-bold tabular-nums text-text-primary">
                {tables.reduce((sum, t) => sum + (t.count ?? 0), 0)}
              </span>
              <span className="text-xs text-text-muted">
                across {tables.filter((t) => t.count != null && t.count > 0).length} populated tables
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            {tables.map((t) => (
              <TableRow key={t.name} t={t} />
            ))}
            {tables.length === 0 && (
              <div className="rounded-xl border border-border-subtle bg-white/[0.02] px-4 py-3 text-xs text-text-muted">
                Waiting to run checks\u2026
              </div>
            )}
          </div>
        </section>

        {/* Footer */}
        <div className="text-center text-[11px] text-text-muted/50">
          This page is only accessible during development. It will not be built for production.
        </div>
      </div>
    </div>
  );
}

// ── Page Export ─────────────────────────────────────────────────────────────

export default function SupabaseHealthPage() {
  if (!isDev) return <AccessDenied />;
  return <HealthCheck />;
}
