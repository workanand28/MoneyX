import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import {
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
} from "serwist";
import { flushCurrentUserOutbox } from "@/lib/bill-photo-db";
import { OFFLINE_PAGES, OFFLINE_PAGES_CACHE } from "@/lib/offline-pages";

type WorkerEvent = Event & { waitUntil(promise: Promise<unknown>): void };
type SyncEvent = WorkerEvent & { tag: string };
type PushEvent = WorkerEvent & { data?: { json(): unknown } };
type WorkerNotification = WorkerEvent & {
  notification: { close(): void; data?: { url?: unknown } };
};
type WorkerClient = {
  url: string;
  focus?: () => Promise<unknown>;
  navigate?: (url: string) => Promise<unknown>;
};

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[];
    location: Location;
    registration: {
      showNotification(
        title: string,
        options: {
          body: string;
          icon: string;
          badge: string;
          tag?: string;
          data: { url: string };
        },
      ): Promise<void>;
    };
    clients: {
      matchAll(options: {
        type: "window";
        includeUncontrolled: boolean;
      }): Promise<WorkerClient[]>;
      openWindow(path: string): Promise<unknown>;
    };
    addEventListener(
      type: "activate",
      listener: (event: WorkerEvent) => void,
    ): void;
    addEventListener(type: "sync", listener: (event: SyncEvent) => void): void;
    addEventListener(type: "push", listener: (event: PushEvent) => void): void;
    addEventListener(
      type: "notificationclick",
      listener: (event: WorkerNotification) => void,
    ): void;
  }
}

declare const self: WorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      // Clerk's code, so a cold start offline can still read the session.
      matcher: ({ sameOrigin, url }) =>
        !sameOrigin && url.pathname.startsWith("/npm/@clerk/"),
      handler: new StaleWhileRevalidate({ cacheName: "clerk-code" }),
    },
    {
      // Clerk's API answers with session tokens, which must not be stored.
      matcher: ({ sameOrigin, url }) =>
        !sameOrigin && url.pathname.startsWith("/v1/"),
      handler: new NetworkOnly(),
    },
    {
      // Never answer "who is signed in?" from a cache.
      matcher: ({ sameOrigin, url }) =>
        sameOrigin && url.pathname === "/api/sync",
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request, sameOrigin, url }) =>
        sameOrigin &&
        OFFLINE_PAGES.includes(url.pathname) &&
        request.headers.get("RSC") === null,
      handler: new NetworkFirst({
        cacheName: OFFLINE_PAGES_CACHE,
        networkTimeoutSeconds: 10,
        plugins: [
          {
            // A redirect to the login page must not replace the screen.
            cacheWillUpdate: async ({ response }) =>
              response.status === 200 && !response.redirected ? response : null,
          },
        ],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();

// Saved screens load the files of the build they came from.
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete(OFFLINE_PAGES_CACHE));
});

self.addEventListener("sync", (event) => {
  if (event.tag === "moneyx-outbox") {
    event.waitUntil(flushCurrentUserOutbox());
  }
});

function readPushData(event: PushEvent): Record<string, unknown> {
  try {
    const data = event.data?.json();
    return typeof data === "object" && data !== null ? { ...data } : {};
  } catch {
    return {};
  }
}

self.addEventListener("push", (event) => {
  const { title, body, url, tag } = readPushData(event);
  event.waitUntil(
    self.registration.showNotification(
      typeof title === "string" ? title : "MoneyX reminder",
      {
        body:
          typeof body === "string" ? body : "You have a new MoneyX reminder.",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        ...(typeof tag === "string" ? { tag } : {}),
        data: { url: typeof url === "string" ? url : "/home" },
      },
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url;
  const path =
    typeof target === "string" &&
    target.startsWith("/") &&
    !target.startsWith("//")
      ? target
      : "/home";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clients) => {
        const open = clients.find(
          (client) => new URL(client.url).origin === self.location.origin,
        );
        if (!open?.focus) return self.clients.openWindow(path);
        await open.focus();
        // Fails for a window this worker does not control yet.
        return open.navigate?.(path).catch(() => undefined);
      }),
  );
});
