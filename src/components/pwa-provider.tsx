"use client";

import { SerwistProvider } from "@serwist/next/react";
import { useEffect, type ReactNode } from "react";

/**
 * Serwist's provider registers the worker itself but does not catch a failed
 * registration (private browsing, plain-HTTP phones, blocked workers): it then
 * reads `registration.waiting` on undefined and throws. Registering here
 * instead lets the app carry on without offline support.
 */
function RegisterWorker() {
  useEffect(() => {
    const serwist = (window as { serwist?: { register(): Promise<unknown> } })
      .serwist;
    serwist?.register().catch(() => undefined);
  }, []);
  return null;
}

export function PwaProvider({
  children,
  disable,
}: {
  children: ReactNode;
  disable: boolean;
}) {
  return (
    <SerwistProvider
      disable={disable}
      register={false}
      reloadOnOnline={false}
      swUrl="/sw.js"
    >
      {disable ? null : <RegisterWorker />}
      {children}
    </SerwistProvider>
  );
}
