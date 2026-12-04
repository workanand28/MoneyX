export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
      <h1 className="enter text-3xl font-bold sm:text-4xl">Page not found</h1>
      <p className="mt-3 text-muted-foreground">
        This page does not exist, or the link is incomplete.
      </p>
      {/* A plain link: next/link would load the signed-in app's code into
          every page, since this page is part of each one. */}
      <a className="mt-6 underline" href="/home">
        Go to your dashboard
      </a>
    </main>
  );
}
