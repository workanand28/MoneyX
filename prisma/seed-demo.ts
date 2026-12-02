import { PrismaClient } from "@prisma/client";
import { DEMO_EMAIL, seedDemo } from "./demo-data";

const prisma = new PrismaClient();

seedDemo(prisma)
  .then(() =>
    console.log(
      `Demo data is ready. Sign in to Clerk as ${DEMO_EMAIL} to use it.`,
    ),
  )
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
