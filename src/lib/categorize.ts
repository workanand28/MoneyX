export type CategorizationCategory = {
  id: string;
  keywords: readonly string[];
};

export type CategorizationMemory = {
  merchantCategories: Readonly<Record<string, string | null>>;
  itemCategories: Readonly<Record<string, string | null>>;
};

export function normalizeCategoryKey(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-IN");
}

function normalizeKeywords(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function findRememberedCategory(
  memory: Readonly<Record<string, string | null>>,
  key: string,
): string | null | undefined {
  return Object.hasOwn(memory, key) ? memory[key] : undefined;
}

export function suggestCategoryId(
  itemName: string,
  categories: readonly CategorizationCategory[],
  memory: CategorizationMemory,
  merchant = "",
): string {
  const itemKey = normalizeCategoryKey(itemName);
  const itemRule = findRememberedCategory(memory.itemCategories, itemKey);
  if (itemRule !== undefined) return itemRule ?? "";

  const merchantKey = normalizeCategoryKey(merchant);
  const merchantCategory = merchantKey
    ? findRememberedCategory(memory.merchantCategories, merchantKey)
    : undefined;
  if (merchantCategory !== undefined) return merchantCategory ?? "";

  const normalizedItem = normalizeKeywords(itemName);
  let bestMatch: { id: string; keywordLength: number } | null = null;

  for (const category of categories) {
    for (const keyword of category.keywords) {
      const normalizedKeyword = normalizeKeywords(keyword);
      if (!normalizedKeyword) continue;

      const matches = ` ${normalizedItem} `.includes(` ${normalizedKeyword} `);
      if (
        matches &&
        normalizedKeyword.length > (bestMatch?.keywordLength ?? 0)
      ) {
        bestMatch = {
          id: category.id,
          keywordLength: normalizedKeyword.length,
        };
      }
    }
  }

  return bestMatch?.id ?? "";
}
