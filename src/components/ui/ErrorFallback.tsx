"use client";

import Link from "next/link";

export function ErrorFallback({
  error,
  reset,
  title = "Something went wrong",
  homeLink = "/",
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  title?: string;
  homeLink?: string;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 h-[400px] w-[400px] rounded-full bg-danger/15 blur-[140px]" />
        <div className="absolute -bottom-40 -right-40 h-[350px] w-[350px] rounded-full bg-danger/10 blur-[120px]" />
      </div>

      <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center">
        <div className="mb-6 inline-flex h-20 w-20 items-center justify-center rounded-3xl bg-danger/15">
          <svg
            className="h-10 w-10 text-danger"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        </div>

        <h1 className="mb-2 text-2xl font-black text-text-primary">{title}</h1>
        <p className="mb-6 max-w-sm text-sm text-text-secondary">
          An unexpected error occurred. Please try again or return to the home page.
        </p>

        {error.digest && (
          <p className="mb-4 rounded-lg bg-white/5 px-3 py-1.5 font-mono text-xs text-text-muted">
            Error: {error.digest}
          </p>
        )}

        <div className="flex gap-3">
          {reset && (
            <button
              onClick={reset}
              className="rounded-xl bg-gradient-to-r from-primary to-accent px-6 py-3 text-sm font-bold text-white shadow-lg shadow-primary/25 transition-all hover:shadow-xl hover:shadow-primary/40 active:scale-[0.98]"
            >
              Try Again
            </button>
          )}
          <Link
            href={homeLink}
            className="rounded-xl border border-border-subtle bg-white/5 px-6 py-3 text-sm font-bold text-text-secondary transition-all hover:bg-white/10 hover:text-text-primary"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}
