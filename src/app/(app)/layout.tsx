import { SplashScreen } from "@/components/app-splash";
import { BottomNav } from "@/components/bottom-nav";
import { BrandMark } from "@/components/brand-mark";
import { OutboxSync } from "@/components/outbox-sync";
import { SessionProvider } from "@/components/session-provider";
import { SignOutButton } from "@/components/sign-out-button";
import { SplashOverlay } from "@/components/splash-overlay";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserButton } from "@clerk/nextjs";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

export const instant = false;

/** Per request: the session read before it already made this dynamic. */
function getServerTime() {
  return Date.now();
}

/**
 * The session and profile checks wait on Clerk and the database, so the
 * MoneyX splash fills the screen meanwhile: on opening the app, and on the
 * way in from sign-in, instead of a blank page.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<SplashScreen />}>
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}

async function SignedInShell({ children }: { children: ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);

  const profile = await prisma.profile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!profile) redirect("/onboarding");

  return (
    <SessionProvider>
      <SplashOverlay />
      <div className="min-h-dvh bg-background pb-[calc(5rem+env(safe-area-inset-bottom))]">
        <header className="glass-bar sticky top-0 z-40 border-b border-border/60 pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4 sm:px-6">
            <Link
              href="/home"
              className="flex items-center gap-2 rounded-lg font-heading text-lg font-semibold tracking-tight"
            >
              <BrandMark />
              <span>MoneyX</span>
            </Link>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <SignOutButton />
              <UserButton />
            </div>
          </div>
        </header>
        <OutboxSync ownerId={session.user.id} renderedAt={getServerTime()} />
        {/*
          Its own element: when a tab is tapped before the page has hydrated,
          React hides the page's server HTML by walking its sibling nodes, and
          in Safari that walk ran on into the bottom nav and left it hidden.
        */}
        <div>{children}</div>
        <BottomNav />
      </div>
    </SessionProvider>
  );
}
