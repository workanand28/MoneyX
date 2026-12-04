import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limitWrites } from "@/lib/rate-limit";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ incomeId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in to remove income." } },
      { status: 401 },
    );
  }
  const limited = await limitWrites(session.user.id);
  if (limited) return limited;
  const { incomeId } = await context.params;
  const deleted = await prisma.extraIncome.deleteMany({
    where: { id: incomeId, userId: session.user.id },
  });
  if (deleted.count === 0) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Income entry not found." } },
      { status: 404 },
    );
  }
  return NextResponse.json({ data: { deleted: true } });
}
