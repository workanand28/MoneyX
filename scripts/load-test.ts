/**
 * Load test: many signed-in people using MoneyX at once.
 *
 *   Local, full app (production build, local database, stand-in for Clerk):
 *     LOAD_DATABASE_URL=postgresql://user:pass@localhost:5432/moneyx_load \
 *       pnpm load:test
 *
 *   Deployed site, public pages only (no sign-in, no writes):
 *     LOAD_URL=https://your-app.example LOAD_CONFIRM_REMOTE=1 pnpm load:test
 *
 * Knobs: LOAD_VUS (concurrent virtual users, default 500), LOAD_DURATION
 * (seconds, default 60), LOAD_RAMP (seconds to reach every user, default 15),
 * LOAD_THINK_MS (pause between one user's requests, default 1000).
 *
 * Exits 1 when any request fails with a 5xx or a network error above
 * LOAD_MAX_ERROR_RATE (default 0.1%), so CI can gate on it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import {
  clerkPublicKey,
  clerkPublishableKey,
  createClerkUserId,
  createSessionCookies,
} from "../e2e/support/clerk-session";

const env = process.env;
const remoteUrl = env.LOAD_URL;
const PORT = env.LOAD_PORT ?? "3200";
const BASE = remoteUrl ?? `http://localhost:${PORT}`;
const VUS = Number(env.LOAD_VUS ?? 500);
const DURATION_S = Number(env.LOAD_DURATION ?? 60);
const RAMP_S = Number(env.LOAD_RAMP ?? 15);
const THINK_MS = Number(env.LOAD_THINK_MS ?? 1000);
const MAX_ERROR_RATE = Number(env.LOAD_MAX_ERROR_RATE ?? 0.001);
const REQUEST_TIMEOUT_MS = 30_000;
const DIST_DIR = env.LOAD_DIST_DIR ?? ".next-e2e";
const CLERK_API_URL = "http://127.0.0.1:54998";

if (remoteUrl && env.LOAD_CONFIRM_REMOTE !== "1") {
  throw new Error(
    "LOAD_URL sends real traffic to a deployed site, which can cost money " +
      "and trip Vercel's DDoS protection. Set LOAD_CONFIRM_REMOTE=1 to go on.",
  );
}

const agent = new (BASE.startsWith("https") ? https : http).Agent({
  keepAlive: true,
  maxSockets: VUS,
});

// ---------- measurement ----------

type Sample = { ms: number; status: number };
const samples = new Map<string, Sample[]>();
const networkErrors = new Map<string, number>();

function record(name: string, sample: Sample) {
  let list = samples.get(name);
  if (!list) samples.set(name, (list = []));
  list.push(sample);
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return (
    sorted[
      Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))
    ] ?? 0
  );
}

// ---------- HTTP ----------

type Response = { status: number; body: string };

function request(
  method: string,
  path: string,
  options: { cookie?: string; json?: unknown } = {},
): Promise<Response> {
  const url = new URL(path, BASE);
  const body =
    options.json === undefined ? undefined : JSON.stringify(options.json);
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        agent,
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          "user-agent": "moneyx-load-test",
          accept: path.startsWith("/api/") ? "application/json" : "text/html",
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(body
            ? {
                "content-type": "application/json",
                "content-length": Buffer.byteLength(body),
                // Same-origin, as the browser would send.
                origin: url.origin,
              }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString(),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function timed(
  name: string,
  method: string,
  path: string,
  options?: { cookie?: string; json?: unknown },
) {
  const start = performance.now();
  try {
    const res = await request(method, path, options);
    record(name, { ms: performance.now() - start, status: res.status });
    return res;
  } catch (cause) {
    const code =
      (cause as NodeJS.ErrnoException).code ?? (cause as Error).message;
    const key = `${name} ${code}`;
    networkErrors.set(key, (networkErrors.get(key) ?? 0) + 1);
    return null;
  }
}

// ---------- virtual users ----------

const today = () => new Date().toISOString().slice(0, 10);

function newBill(n: number) {
  const amount = String(1000 + (n % 50) * 137);
  return {
    clientId: randomUUID(),
    merchant: `Load test shop ${n}`,
    billDate: today(),
    totalPaise: amount,
    items: [
      {
        name: "Item",
        qty: 1,
        unitPricePaise: amount,
        amountPaise: amount,
        categoryId: null,
      },
    ],
    charges: [],
    // Different merchants already, but never stop on a look-alike.
    confirmDuplicate: true,
  };
}

/** Signs a new person in and finishes onboarding, as on first visit. */
async function signUp(index: number): Promise<string | null> {
  const run = env.LOAD_RUN_ID ?? process.pid;
  const clerkUserId = createClerkUserId({
    name: `Load ${index}`,
    email: `load-${run}-${index}@example.invalid`,
  });
  const cookie = createSessionCookies(clerkUserId, BASE)
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const res = await timed("PATCH /api/me (onboard)", "PATCH", "/api/me", {
    cookie,
    json: { monthlyIncomePaise: "5000000", cycleDay: 1 },
  });
  return res && res.status < 300 ? cookie : null;
}

type Action = {
  weight: number;
  run: (cookie: string, n: number) => Promise<unknown>;
};

const signedInMix: Action[] = [
  { weight: 25, run: (c) => timed("GET /home", "GET", "/home", { cookie: c }) },
  {
    weight: 15,
    run: (c) => timed("GET /bills", "GET", "/bills", { cookie: c }),
  },
  {
    weight: 5,
    run: (c) => timed("GET /goals", "GET", "/goals", { cookie: c }),
  },
  {
    weight: 5,
    run: (c) => timed("GET /groups", "GET", "/groups", { cookie: c }),
  },
  {
    weight: 20,
    run: (c) =>
      timed("GET /api/bills", "GET", "/api/bills?limit=20", { cookie: c }),
  },
  {
    weight: 10,
    run: (c) => timed("GET /api/summary", "GET", "/api/summary", { cookie: c }),
  },
  {
    weight: 15,
    run: (c, n) =>
      timed("POST /api/bills", "POST", "/api/bills", {
        cookie: c,
        json: newBill(n),
      }),
  },
  {
    weight: 5,
    run: (c) => timed("GET /api/me", "GET", "/api/me", { cookie: c }),
  },
];

const publicMix: Action[] = [
  { weight: 50, run: () => timed("GET /", "GET", "/") },
  { weight: 20, run: () => timed("GET /sign-in", "GET", "/sign-in") },
  {
    weight: 10,
    run: () => timed("GET /manifest", "GET", "/manifest.webmanifest"),
  },
  { weight: 10, run: () => timed("GET /offline", "GET", "/offline") },
  // Signed out: must answer 401 quickly, never 5xx.
  { weight: 10, run: () => timed("GET /api/me (401)", "GET", "/api/me") },
];

function pick(mix: Action[]) {
  const total = mix.reduce((sum, { weight }) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const action of mix) {
    roll -= action.weight;
    if (roll < 0) return action;
  }
  return mix[0]!;
}

async function virtualUser(index: number, stopAt: number) {
  // Spread arrivals over the ramp, like a crowd rather than one burst.
  await sleep((RAMP_S * 1000 * index) / VUS);
  let cookie = "";
  if (!remoteUrl) {
    const signedIn = await signUp(index);
    if (!signedIn) return;
    cookie = signedIn;
  }
  const mix = remoteUrl ? publicMix : signedInMix;
  let n = 0;
  while (Date.now() < stopAt) {
    await pick(mix).run(cookie, index * 100_000 + n++);
    // Jitter, so users do not move in lockstep.
    await sleep(THINK_MS * (0.5 + Math.random()));
  }
}

// ---------- local server ----------

const children: ChildProcess[] = [];

function start(
  command: string,
  args: string[],
  extraEnv: Record<string, string>,
) {
  const child = spawn(command, args, {
    env: { ...process.env, ...extraEnv },
    stdio: ["ignore", "inherit", "inherit"],
    shell: process.platform === "win32",
  });
  children.push(child);
  return child;
}

async function waitFor(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await new Promise<void>((resolve, reject) =>
        http.get(url, (res) => (res.resume(), resolve())).on("error", reject),
      );
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`${url} did not start in time.`);
}

async function startLocalStack() {
  const databaseUrl = env.LOAD_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "Set LOAD_DATABASE_URL to a local Postgres database. The test creates " +
        "thousands of users and bills, so never point it at Supabase.",
    );
  }
  if (!["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
    throw new Error("LOAD_DATABASE_URL must point at a local database.");
  }
  const serverEnv = {
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    INVITE_TOKEN_SECRET: "load-test-only-secret-do-not-use-elsewhere",
    NEXT_DIST_DIR: DIST_DIR,
    CLERK_API_URL,
    CLERK_JWT_KEY: clerkPublicKey,
    CLERK_SECRET_KEY: "sk_live_load_test_not_a_real_key",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: clerkPublishableKey,
    NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
    // Like one Vercel instance; override to see the effect of the pool size.
    DATABASE_POOL_MAX: env.DATABASE_POOL_MAX ?? "5",
  };

  start("node", ["e2e/support/mock-clerk-api.mjs"], {});
  await waitFor(`${CLERK_API_URL}/health`, 10_000);

  const migrate = start(
    "pnpm",
    ["exec", "prisma", "migrate", "deploy"],
    serverEnv,
  );
  await new Promise((resolve) => migrate.on("exit", resolve));
  const seed = start("pnpm", ["db:seed"], serverEnv);
  await new Promise((resolve) => seed.on("exit", resolve));

  if (!existsSync(`${DIST_DIR}/BUILD_ID`) || env.LOAD_REBUILD === "1") {
    console.log(`Building into ${DIST_DIR} (production, as on Vercel)...`);
    const build = start("pnpm", ["build:pwa"], serverEnv);
    const code = await new Promise((resolve) => build.on("exit", resolve));
    if (code !== 0) throw new Error("Build failed.");
  }
  start("pnpm", ["exec", "next", "start", "-p", PORT], serverEnv);
  await waitFor(`${BASE}/offline`, 120_000);
}

function stopLocalStack() {
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === "win32" && child.pid) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  }
}

// ---------- report ----------

function report(elapsedS: number) {
  let total = 0;
  let serverErrors = 0;
  const rows = [...samples.entries()].sort(([a], [b]) => a.localeCompare(b));
  console.log(
    `\n${"endpoint".padEnd(28)} ${"count".padStart(7)} ${"p50".padStart(7)} ${"p95".padStart(7)} ${"p99".padStart(7)} ${"max".padStart(7)}  statuses`,
  );
  for (const [name, list] of rows) {
    const ms = list.map(({ ms }) => ms).sort((a, b) => a - b);
    const statuses = new Map<number, number>();
    for (const { status } of list) {
      statuses.set(status, (statuses.get(status) ?? 0) + 1);
      if (status >= 500) serverErrors++;
    }
    total += list.length;
    const fmt = (v: number) => `${Math.round(v)}ms`.padStart(7);
    console.log(
      `${name.padEnd(28)} ${String(list.length).padStart(7)} ${fmt(percentile(ms, 50))} ${fmt(percentile(ms, 95))} ${fmt(percentile(ms, 99))} ${fmt(ms.at(-1) ?? 0)}  ${[
        ...statuses,
      ]
        .map(([s, c]) => `${s}×${c}`)
        .join(" ")}`,
    );
  }
  const failedNetwork = [...networkErrors.values()].reduce((a, b) => a + b, 0);
  for (const [key, count] of networkErrors)
    console.log(`network error: ${key} ×${count}`);
  const attempts = total + failedNetwork;
  const errorRate = attempts ? (serverErrors + failedNetwork) / attempts : 0;
  console.log(
    `\n${VUS} virtual users, ${elapsedS.toFixed(0)}s: ${attempts} requests, ` +
      `${(attempts / elapsedS).toFixed(0)} req/s, ` +
      `${serverErrors} server errors, ${failedNetwork} network errors ` +
      `(${(errorRate * 100).toFixed(3)}%).`,
  );
  return errorRate <= MAX_ERROR_RATE && attempts > 0;
}

// ---------- main ----------

async function main() {
  if (!remoteUrl) await startLocalStack();
  console.log(
    `\nLoad: ${VUS} virtual users against ${BASE}, ramp ${RAMP_S}s, ` +
      `${DURATION_S}s total, ~${THINK_MS}ms think time.`,
  );
  const started = Date.now();
  const stopAt = started + DURATION_S * 1000;
  const progress = setInterval(() => {
    const done = [...samples.values()].reduce((a, l) => a + l.length, 0);
    console.log(
      `  ${Math.round((Date.now() - started) / 1000)}s: ${done} requests`,
    );
  }, 10_000);
  await Promise.all(
    Array.from({ length: VUS }, (_, i) => virtualUser(i, stopAt)),
  );
  clearInterval(progress);
  const ok = report((Date.now() - started) / 1000);
  stopLocalStack();
  agent.destroy();
  process.exit(ok ? 0 : 1);
}

process.on("SIGINT", () => {
  stopLocalStack();
  process.exit(130);
});

main().catch((cause) => {
  console.error(cause);
  stopLocalStack();
  process.exit(1);
});
