"use client";

import { ErrorFallback } from "@/components/ui/ErrorFallback";

export default function PlayError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorFallback error={error} reset={reset} title="Game Error" homeLink="/" />;
}
