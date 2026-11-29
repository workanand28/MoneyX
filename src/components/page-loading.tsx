export function PageLoading({ label }: { label: string }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <p className="sr-only" role="status">
        {label}
      </p>
      <div aria-hidden="true" className="animate-pulse space-y-10">
        <div className="space-y-3">
          <div className="h-4 w-20 rounded-full bg-muted" />
          <div className="h-9 w-44 rounded-full bg-muted" />
        </div>
        <div className="wash-hero space-y-4 p-6">
          <div className="h-3 w-28 rounded-full bg-background/70" />
          <div className="h-14 w-56 rounded-2xl bg-background/70" />
          <div className="h-6 w-40 rounded-full bg-background/70" />
        </div>
        <div className="space-y-4">
          <div className="h-3 w-32 rounded-full bg-muted" />
          {[0, 1, 2].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <div className="size-10 shrink-0 rounded-2xl bg-muted" />
              <div className="h-4 flex-1 rounded-full bg-muted" />
              <div className="h-4 w-16 rounded-full bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
