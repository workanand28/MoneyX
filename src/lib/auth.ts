import { auth as clerkAuth, currentUser } from "@clerk/nextjs/server";
import { Prisma } from "@prisma/client";
import { cache } from "react";
import { prisma } from "@/lib/prisma";

type ClerkUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

function getDisplayName(user: ClerkUser, email: string): string {
  return (
    user.fullName?.trim() ||
    user.username?.trim() ||
    email.split("@")[0] ||
    "MoneyX user"
  );
}

/** Links a Clerk user's first visit to their MoneyX user, or creates one. */
async function linkApplicationUser(clerkUser: ClerkUser) {
  const primary = clerkUser.primaryEmailAddress;
  if (!primary) throw new Error("Clerk account is missing an email address.");
  const email = primary.emailAddress;
  const emailVerified = primary.verification?.status === "verified";

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.clerkUserId && existing.clerkUserId !== clerkUser.id) {
    throw new Error("This email is already linked to another account.");
  }
  // Otherwise anyone could claim an account by typing its email address.
  if (existing && !emailVerified) {
    throw new Error("Verify your email before linking this account.");
  }

  try {
    return await prisma.user.upsert({
      where: { email },
      create: {
        clerkUserId: clerkUser.id,
        name: getDisplayName(clerkUser, email),
        email,
        emailVerified,
      },
      update: { clerkUserId: clerkUser.id, emailVerified },
    });
  } catch (cause) {
    // A parallel first request may have created the same user already.
    if (
      cause instanceof Prisma.PrismaClientKnownRequestError &&
      cause.code === "P2002"
    ) {
      const created = await prisma.user.findUnique({
        where: { clerkUserId: clerkUser.id },
      });
      if (created) return created;
    }
    throw cause;
  }
}

const PROFILE_REFRESH_MS = 24 * 60 * 60 * 1000;

type ApplicationUser = Awaited<ReturnType<typeof linkApplicationUser>>;

/** Copies an email changed in Clerk, at most once a day per user. */
async function refreshEmail(user: ApplicationUser): Promise<ApplicationUser> {
  if (Date.now() - user.updatedAt.getTime() < PROFILE_REFRESH_MS) return user;
  try {
    // First, so a failure is also retried a day later and not on every request.
    await prisma.user.update({
      where: { id: user.id },
      data: { updatedAt: new Date() },
    });
    const primary = (await currentUser())?.primaryEmailAddress;
    // Only a verified address, since it can link an account.
    if (
      primary?.verification?.status !== "verified" ||
      primary.emailAddress === user.email
    ) {
      return user;
    }
    return await prisma.user.update({
      where: { id: user.id },
      data: { email: primary.emailAddress, emailVerified: true },
    });
  } catch (cause) {
    // Clerk being unreachable, or the address belonging to another account,
    // must not sign anyone out.
    console.error("Could not refresh the user's email:", cause);
    return user;
  }
}

// cache() shares one lookup between the layout and page of the same render.
const loadSession = cache(async () => {
  const { userId: clerkUserId } = await clerkAuth();
  if (!clerkUserId) return null;

  let user = await prisma.user.findUnique({ where: { clerkUserId } });
  if (user) {
    user = await refreshEmail(user);
  } else {
    // Calls Clerk's API, so only on the first visit.
    const clerkUser = await currentUser();
    if (!clerkUser) return null;
    user = await linkApplicationUser(clerkUser);
  }
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
    },
  };
});

export const auth = {
  api: {
    async getSession(input?: { headers?: Headers }) {
      void input;
      return loadSession();
    },
  },
};
