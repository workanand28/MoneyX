import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const categories = [
    {
      name: "Dining",
      slug: "dining",
      keywords: [
        "restaurant",
        "cafe",
        "chai",
        "tea",
        "dinner",
        "khana",
        "nashta",
        "biryani",
        "food",
      ],
    },
    {
      name: "Groceries",
      slug: "groceries",
      keywords: [
        "doodh",
        "atta",
        "paneer",
        "kirana",
        "sabzi",
        "grocery",
        "milk",
        "flour",
        "rice",
        "vegetable",
      ],
    },
    {
      name: "Transport",
      slug: "transport",
      keywords: [
        "fuel",
        "petrol",
        "diesel",
        "metro",
        "cab",
        "auto",
        "bus",
        "taxi",
      ],
    },
    {
      name: "Health",
      slug: "health",
      keywords: [
        "medicine",
        "pharmacy",
        "doctor",
        "dawai",
        "hospital",
        "medical",
      ],
    },
    {
      name: "Bills",
      slug: "bills",
      keywords: [
        "electricity",
        "internet",
        "recharge",
        "bijli",
        "paani",
        "water bill",
      ],
    },
    {
      name: "Housing",
      slug: "housing",
      keywords: ["rent", "kiraya", "landlord", "lease", "maintenance"],
    },
    {
      name: "Alcohol",
      slug: "alcohol",
      keywords: [
        "alcohol",
        "beer",
        "wine",
        "whisky",
        "whiskey",
        "vodka",
        "liquor",
      ],
    },
    {
      name: "Shopping",
      slug: "shopping",
      keywords: ["clothing", "online shopping", "kapde", "shopping", "shoes"],
    },
    {
      name: "Entertainment",
      slug: "entertainment",
      keywords: ["movie", "cinema", "game", "film", "manoranjan", "streaming"],
    },
  ];

  for (const category of categories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, keywords: category.keywords },
      create: category,
    });
  }

  const user = await prisma.user.upsert({
    where: { email: "demo@moneyx.app" },
    update: {
      name: "MoneyX Demo",
      emailVerified: true,
    },
    create: {
      name: "MoneyX Demo",
      email: "demo@moneyx.app",
      emailVerified: true,
    },
  });

  await prisma.profile.upsert({
    where: { userId: user.id },
    update: { monthlyIncomePaise: 500000n, cycleDay: 1 },
    create: { userId: user.id, monthlyIncomePaise: 500000n, cycleDay: 1 },
  });

  await prisma.goal.upsert({
    where: { userId_clientId: { userId: user.id, clientId: "demo-ps5" } },
    update: {},
    create: {
      clientId: "demo-ps5",
      userId: user.id,
      name: "PS5",
      targetPaise: 6999000n,
      priority: 1,
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
