import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import type { ReactNode } from "react";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/auth-paths";

/**
 * Clerk for the pages that need it. Kept out of the root layout so the landing
 * and offline pages do not download its code.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      afterSignOutUrl={SIGN_IN_PATH}
      appearance={{ theme: shadcn }}
      signInUrl={SIGN_IN_PATH}
      signUpUrl={SIGN_UP_PATH}
    >
      {children}
    </ClerkProvider>
  );
}
