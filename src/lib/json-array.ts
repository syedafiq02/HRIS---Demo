import type { Prisma } from "@/generated/prisma/client";

/**
 * Reads a JSON column that stores a list of strings (SQLite has no array columns),
 * e.g. TrainingProgramme.skills or LeavePolicy.employmentTypes.
 * Anything that isn't a string is dropped.
 */
export function jsonStringArray<T extends string = string>(value: Prisma.JsonValue): T[] {
  return Array.isArray(value) ? (value.filter((v) => typeof v === "string") as T[]) : [];
}
