import { NextResponse } from "next/server";
import type { z } from "zod";

export type FieldErrors = Record<string, string[]>;

/** Messages by dotted path ("items.0.name"); object-level errors use "_form". */
export function getFieldErrors(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.map(String).join(".") || "_form";
    const messages = (fields[path] ??= []);
    if (!messages.includes(issue.message)) messages.push(issue.message);
  }
  return fields;
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  fields?: FieldErrors,
) {
  return NextResponse.json(
    { error: { code, message, ...(fields ? { fields } : {}) } },
    { status },
  );
}

export function validationError(error: z.ZodError, message: string) {
  return errorResponse(422, "VALIDATION_ERROR", message, getFieldErrors(error));
}

/** The parsed JSON body, or undefined when it is not valid JSON. */
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export function invalidJsonError() {
  return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON.");
}
