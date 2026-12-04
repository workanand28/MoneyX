import { z } from "zod";

export const customCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .transform((name) => name.replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(1, "Enter a name for the category.")
        .max(40, "Keep the name under 40 characters.")
        .regex(/\p{L}|\p{N}/u, "Use at least one letter or number."),
    ),
});

/** The category a save made, or the one with that name that already exists. */
export const categoryResponseSchema = z.object({
  data: z
    .object({
      id: z.string(),
      name: z.string(),
      keywords: z.array(z.string()),
      custom: z.boolean(),
    })
    .optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      existing: z
        .object({
          id: z.string(),
          name: z.string(),
          keywords: z.array(z.string()),
          custom: z.boolean(),
        })
        .optional(),
    })
    .optional(),
});
