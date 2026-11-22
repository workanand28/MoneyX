import { SignIn } from "@clerk/nextjs";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { AuthFrame, AuthLoading } from "@/components/auth-frame";
import { SignedOutCleanup } from "@/components/signed-out-cleanup";
import { getOnboardingPath, getSafeReturnPath } from "@/lib/auth-paths";

export const metadata: Metadata = { title: "Sign in · MoneyX" };

// Also what shows if Clerk cannot be reached, instead of an empty page.
const loading = <AuthLoading label="Loading sign-in…" />;

type SearchParams = Promise<{ redirect_url?: string | string[] }>;

async function SignInForm({ searchParams }: { searchParams: SearchParams }) {
  const origin = `https://${(await headers()).get("host") ?? "localhost"}`;
  const { redirect_url: requested } = await searchParams;
  const returnPath = getSafeReturnPath(
    typeof requested === "string"
      ? requested.replace(/^http:/, "https:")
      : requested,
    origin,
  );
  return (
    <SignIn
      fallback={loading}
      fallbackRedirectUrl="/home"
      // A first visit with Google starts here and still needs onboarding.
      signUpForceRedirectUrl={getOnboardingPath(returnPath)}
    />
  );
}

export default function SignInPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <AuthFrame>
      <main className="flex justify-center">
        <h1 className="sr-only">Sign in to MoneyX</h1>
        <SignedOutCleanup />
        <Suspense fallback={loading}>
          <SignInForm searchParams={searchParams} />
        </Suspense>
      </main>
    </AuthFrame>
  );
}
