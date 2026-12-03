"use client";

export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
      <h1 className="enter text-3xl font-bold sm:text-4xl">Something went wrong</h1>
      <p className="mt-3 text-muted-foreground">
        MoneyX could not load this page. Nothing you saved was changed.
      </p>
      <button
        className="mt-6 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
        onClick={() => retry()}
        type="button"
      >
        Try again
      </button>
      {error.digest ? (
        <p className="mt-6 text-xs text-muted-foreground">
          Error {error.digest}
        </p>
      ) : null}
    </main>
  );
}
