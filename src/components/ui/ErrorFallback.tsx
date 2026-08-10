"use client";

import Link from "next/link";
import LaserBackground from "@/components/ui/LaserBackground";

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
    <div className="cinema-landing-stage relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4">
      <div className="pointer-events-none absolute inset-0">
        <LaserBackground />
        <div className="spotlight-left" />
        <div className="spotlight-right" />
      </div>

      <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center">
        <div className="film-icon-plate mb-6 h-20 w-20 text-[#f87171]">
          <svg
            className="h-10 w-10 text-[#f87171]"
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

        <h1 className="film-heading mb-2 text-2xl">{title}</h1>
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
              className="film-cta film-cta-primary px-6 py-3 text-sm"
            >
              Try Again
            </button>
          )}
          <Link
            href={homeLink}
            className="film-cta film-cta-wireframe px-6 py-3 text-sm"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}
