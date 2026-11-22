import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/auth-paths";

const protectedPaths = [
  "/home",
  "/bills",
  "/groups",
  "/goals",
  "/summary",
  "/wrapped",
  "/insights",
  "/onboarding",
];

// Pages and API routes also check the session themselves; this only sends
// signed-out visitors to sign in and back again.
export default clerkMiddleware(
  async (auth, request) => {
    const { pathname, search } = request.nextUrl;
    const isProtected = protectedPaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    );
    if (!isProtected) return;

    const { userId } = await auth();
    if (userId) return;
    const signIn = new URL(SIGN_IN_PATH, request.url);
    signIn.searchParams.set("redirect_url", pathname + search);
    return NextResponse.redirect(signIn);
  },
  {
    signInUrl: SIGN_IN_PATH,
    signUpUrl: SIGN_UP_PATH,
    // Optional: verifies tokens without fetching Clerk's public key.
    ...(process.env.CLERK_JWT_KEY ? { jwtKey: process.env.CLERK_JWT_KEY } : {}),
  },
);

export const config = {
  matcher: [
    // Not "/": the landing page is public and needs no session.
    // The cron route has its own bearer token, which is not a Clerk token.
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|offline|tesseract/|api/cron/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).+)",
  ],
};
