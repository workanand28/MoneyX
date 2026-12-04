import {
  ArrowRight,
  Camera,
  Flag,
  Repeat,
  RotateCcw,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";

const features: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Camera,
    title: "Scan a bill",
    body: "Items, GST and the total are read on your phone. The photo never leaves it.",
  },
  {
    icon: Users,
    title: "Split with flatmates",
    body: "Split by item or by ratio, settle over UPI, and both sides confirm.",
  },
  {
    icon: Flag,
    title: "Plan for goals",
    body: "Know what is safe to spend today, and what a purchase does to each goal.",
  },
  {
    icon: TrendingUp,
    title: "Your own inflation rate",
    body: "The same butter, atta and dal, bill after bill: see what your usual things cost now, not a national average.",
  },
  {
    icon: Repeat,
    title: "Catch repeat charges",
    body: "Subscriptions and plans found from your bills, with a reminder the day before each one is charged.",
  },
  {
    icon: RotateCcw,
    title: "Look back each month",
    body: "A short recap of every cycle: where it went, your best streak, your score.",
  },
];

// Colours for the dark preview surface, the same in both themes.
const previewRows = [
  { name: "Groceries", amount: "₹4,120", share: 62, color: "#9fe870" },
  { name: "Dining", amount: "₹1,860", share: 28, color: "#f3a566" },
  { name: "Transport", amount: "₹640", share: 10, color: "#8f8a80" },
];

/** A static preview of the dashboard's headline numbers. */
function Preview() {
  return (
    <div aria-hidden="true" className="hero-ink enter enter-2 p-6 sm:p-8">
      <p className="section-label hero-muted">Spent this cycle</p>
      <p className="display-number mt-4 text-[3.75rem] sm:text-7xl">
        <span className="mr-[0.04em] align-[0.08em] text-[0.62em] opacity-70">
          ₹
        </span>
        6,620
      </p>
      <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm">
        <span className="hero-strong font-semibold">↓ 12%</span>
        <span className="hero-muted">than last cycle</span>
      </p>
      <div className="mt-7 flex h-2 gap-1">
        {previewRows.map(({ name, share, color }) => (
          <span
            className="rounded-full"
            key={name}
            style={{ width: `${share}%`, backgroundColor: color }}
          />
        ))}
      </div>
      <ul className="mt-4 text-sm">
        {previewRows.map(({ name, amount, share, color }) => (
          <li
            className="hero-rule flex items-center justify-between border-t py-3 first:border-t-0"
            key={name}
          >
            <span className="flex items-center gap-2.5">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: color }}
              />
              {name}
            </span>
            <span className="tabular-nums">
              <span className="font-medium">{amount}</span>
              <span className="hero-muted ml-2">{share}%</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="hero-rule mt-3 grid grid-cols-2 gap-6 border-t pt-5">
        <div>
          <p className="hero-muted text-xs">Safe per day</p>
          <p className="display-number hero-strong mt-2 text-2xl">₹412</p>
        </div>
        <div>
          <p className="hero-muted text-xs">Rohan owes you</p>
          <p className="display-number mt-2 text-2xl">₹1,250</p>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
        <span className="flex items-center gap-2 font-heading text-lg font-semibold tracking-tight">
          <BrandMark />
          <span aria-hidden="true">MoneyX</span>
        </span>
        {/* Plain links: next/link here loads the signed-in app's code, Clerk
            included, on every visit and slows the first paint on phones. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- see above */}
        <a
          className="pressable rounded-full px-4 py-2 text-sm font-semibold hover:bg-secondary"
          href="/sign-in"
        >
          Sign in
        </a>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-5">
        <section className="grid items-center gap-10 py-8 sm:py-16 lg:grid-cols-[1.1fr_1fr]">
          {/* The headline is the largest paint, so it shows at once; the rest rises in. */}
          <div>
            <h1 className="text-[2.9rem] leading-none font-bold sm:text-7xl">
              <span className="sr-only">MoneyX: </span>
              Spend clearly.
              <br />
              Split <span className="text-ink">fairly.</span>
              <br />
              <span className="text-muted-foreground">Save on purpose.</span>
            </h1>
            <p className="enter enter-1 mt-6 max-w-md text-lg text-pretty text-muted-foreground">
              Bills, shared expenses and savings goals in one place, built for
              how money actually moves between friends and flatmates in India.
            </p>
            <div className="enter enter-2 mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
              <a
                className="pressable inline-flex h-13 items-center justify-center gap-2 rounded-full bg-primary px-7 font-semibold text-primary-foreground"
                href="/home"
              >
                Open app
                <ArrowRight aria-hidden="true" size={18} />
              </a>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain link, like Sign in */}
              <a
                className="pressable inline-flex h-13 items-center justify-center rounded-full px-6 font-semibold hover:bg-secondary"
                href="/sign-up"
              >
                Create an account
              </a>
            </div>
            <p className="mt-4 text-center text-sm text-muted-foreground sm:text-left">
              Works offline, installs like an app.
            </p>
            <PwaInstallPrompt />
          </div>
          <Preview />
        </section>

        <section aria-label="Features" className="enter enter-3 py-6">
          <p className="section-label">What it does</p>
          <div className="mt-4 grid gap-x-12 sm:grid-cols-2">
            {features.map(({ icon: Icon, title, body }) => (
              <article className="flex gap-4 py-5" key={title}>
                <span aria-hidden="true" className="icon-well size-11">
                  <Icon size={19} strokeWidth={1.9} />
                </span>
                <div>
                  <h2 className="text-lg font-semibold">{title}</h2>
                  <p className="mt-1 text-sm text-pretty text-muted-foreground">
                    {body}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto mt-10 flex w-full max-w-5xl items-center justify-between px-5 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground">
        <span className="flex items-center gap-2 font-heading font-semibold text-foreground">
          <BrandMark size={20} />
          MoneyX
        </span>
        <span>Your data stays on your account.</span>
      </footer>
    </div>
  );
}
