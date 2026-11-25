import { describe, expect, it } from "vitest";
import { saveGroupRulesSchema } from "./schema";

describe("group split rule validation", () => {
  it("rejects multiple rules for the same member and category", () => {
    const result = saveGroupRulesSchema.safeParse({
      rules: [
        {
          categoryId: "alcohol",
          memberId: "member-1",
          mode: "exclude",
          ratio: 0,
        },
        {
          categoryId: "alcohol",
          memberId: "member-1",
          mode: "ratio",
          ratio: 1,
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it("allows fixed ratios for separate members in one category", () => {
    const result = saveGroupRulesSchema.safeParse({
      rules: [
        {
          categoryId: "rent",
          memberId: "member-1",
          mode: "ratio",
          ratio: 40,
        },
        {
          categoryId: "rent",
          memberId: "member-2",
          mode: "ratio",
          ratio: 60,
        },
      ],
    });

    expect(result.success).toBe(true);
  });
});
