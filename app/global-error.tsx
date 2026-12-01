"use client";

import "./globals.css";
import { useEffect } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

/**
 * Last-resort boundary for errors thrown in the root layout itself (providers,
 * fonts, the assistant), which app/error.tsx cannot catch because it renders
 * inside that layout. It replaces the whole document, so it brings its own
 * <html>/<body> and uses no providers (theme, Redux) that may be what failed.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled root error:", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="bg-background font-sans text-foreground antialiased">
        <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            StudentSync couldn&apos;t load. Your data and registrations are safe.
          </p>
          {error.digest && (
            <p className="mt-3 rounded-lg border border-border px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
              Ref: {error.digest}
            </p>
          )}
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground"
            >
              <RotateCw className="h-4 w-4" />
              Try again
            </button>
            {/* A full reload (not client navigation) rebuilds the layout that failed. */}
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              className="inline-flex h-10 items-center rounded-xl border border-border px-5 text-sm font-medium"
            >
              Back home
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
