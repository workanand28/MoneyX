import { SignUp } from "@clerk/nextjs";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { AuthFrame, AuthLoading } from "@/components/auth-frame";
import { getOnboardingPath, getSafeReturnPath } from "@/lib/auth-paths";

export const metadata: Metadata = { title: "Sign up · MoneyX" };

// Also what shows if Clerk cannot be reached, instead of an empty page.
const loading = <AuthLoading label="Loading sign-up…" />;

type SearchParams = Promise<{ redirect_url?: string | string[] }>;

async function SignUpForm({ searchParams }: { searchParams: SearchParams }) {
  const origin = `https://${(await headers()).get("host") ?? "localhost"}`;
  const { redirect_url: requested } = await searchParams;
  const returnPath = getSafeReturnPath(
    typeof requested === "string"
      ? requested.replace(/^http:/, "https:")
      : requested,
    origin,
  );
  return (
    <SignUp
      fallback={loading}
      forceRedirectUrl={getOnboardingPath(returnPath)}
    />
  );
}

export default function SignUpPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <AuthFrame>
      <main className="flex justify-center">
        <h1 className="sr-only">Create your MoneyX account</h1>
        <Suspense fallback={loading}>
          <SignUpForm searchParams={searchParams} />
        </Suspense>
      </main>
    </AuthFrame>
  );
}
