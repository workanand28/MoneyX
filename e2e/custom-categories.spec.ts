import { expect, test } from "./support/test";
import { signUp } from "./support/sign-up";

test("what was it for suggests past and everyday expenses as you type", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  const name = form.getByRole("combobox", { name: "What was it for?" });
  const suggestions = form.getByRole("listbox", {
    name: "Suggestions for What was it for?",
  });
  const saved = page.getByRole("region", { name: "Saved bills" });

  await name.fill("Chicken biryani");
  await form.getByLabel("Amount (₹)").fill("220");
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form.getByRole("status")).toHaveText(
    "Chicken biryani · ₹220 added.",
  );

  // The user's own expense, then an everyday one.
  await name.fill("chi");
  await expect(suggestions.getByRole("option").first()).toHaveText(
    "Chicken biryani",
  );
  await name.press("ArrowDown");
  await name.press("Enter");
  await expect(name).toHaveValue("Chicken biryani");
  await expect(suggestions).toHaveCount(0);
  // Enter picked the suggestion; it did not save a second expense.
  await expect(form.getByRole("status")).toHaveCount(0);
  await expect(
    saved.getByRole("heading", { name: "Chicken biryani" }),
  ).toHaveCount(1);

  // A typo still finds it.
  await name.fill("petrl");
  await suggestions.getByRole("option", { name: "Petrol" }).click();
  await expect(name).toHaveValue("Petrol");
});

test("a user makes a category of their own, files an expense, and deletes it", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/bills");
  await page.getByRole("button", { name: "Add expense manually" }).click();
  const form = page.getByRole("region", { name: "Add expense" });
  const category = form.getByRole("combobox", { name: /^Category/ });

  await category.selectOption({ label: "+ New category…" });
  await form
    .getByRole("textbox", { name: "New category name" })
    .fill("Pet care");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(category.locator("option:checked")).toHaveText("Pet care");

  await form
    .getByRole("combobox", { name: "What was it for?" })
    .fill("Dog food");
  await form.getByLabel("Amount (₹)").fill("650");
  await form.getByRole("button", { name: "Save expense" }).click();
  const saved = page.getByRole("region", { name: "Saved bills" });
  // The bills of this cycle, not the list's own category filter.
  const cycle = saved.getByRole("region", { name: /^Cycle / });
  await expect(cycle.getByRole("heading", { name: "Dog food" })).toBeVisible();
  await expect(cycle.getByText("Pet care")).toBeVisible();

  // Named like the category, a new item is filed under it on its own.
  await form
    .getByRole("combobox", { name: "What was it for?" })
    .fill("pet care");
  await expect(category.locator("option:checked")).toHaveText("Pet care");

  // Only the user's own categories can be deleted, from the list of them.
  await page.getByText("Your categories (1)").click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete Pet care category" }).click();
  await expect(page.getByText("Pet care deleted.")).toBeVisible();
  await expect(cycle.getByText("Pet care")).toHaveCount(0);
  await expect(saved.getByRole("option", { name: "Pet care" })).toHaveCount(0);
  await expect(category.locator("option", { hasText: "Pet care" })).toHaveCount(
    0,
  );
});
