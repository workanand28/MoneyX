import { connection, NextResponse } from "next/server";
import { vapidPublicKey } from "@/lib/push";

export async function GET() {
  // Read per request; a prerender would freeze the build machine's key.
  await connection();
  const key = vapidPublicKey();
  return key
    ? NextResponse.json({ data: { publicKey: key } })
    : NextResponse.json(
        {
          error: {
            code: "PUSH_NOT_CONFIGURED",
            message: "Push reminders are not configured on this server.",
          },
        },
        { status: 503 },
      );
}
