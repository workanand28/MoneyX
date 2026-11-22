"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";
import { clearPrivateData } from "@/lib/private-data";

/**
 * Covers signing out from Clerk's own menu or another device, which lands on
 * the sign-in page without passing through our sign-out button.
 */
export function SignedOutCleanup() {
  const { isLoaded, isSignedIn } = useAuth();
  useEffect(() => {
    if (isLoaded && !isSignedIn && navigator.onLine) void clearPrivateData();
  }, [isLoaded, isSignedIn]);
  return null;
}
