import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import {
  GstSection,
  InsightsIntro,
  PriceWatchSection,
  RecurringSection,
} from "@/components/insights/insights-view";
import { auth } from "@/lib/auth";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { loadInsights } from "@/lib/insights-data";

export const metadata: Metadata = { title: "Insights · MoneyX" };

export default async function InsightsPage() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect(SIGN_IN_PATH);
  const insights = await loadInsights(session.user.id);

  return (
    <main className="mx-auto max-w-3xl px-5 pt-7 pb-10 sm:px-6">
      <h1 className="enter font-heading text-[2.5rem] leading-tight font-bold">
        Insights
      </h1>
      <InsightsIntro billCount={insights.billCount} />
      <div className="mt-10 space-y-10">
        <PriceWatchSection watch={insights.priceWatch} />
        <RecurringSection radar={insights.recurring} />
        <GstSection gst={insights.gst} />
      </div>
    </main>
  );
}
