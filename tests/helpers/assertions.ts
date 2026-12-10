import { expect } from "vitest";
import type { ConfigurationItem } from "../../src/types.js";

/** Fail if two CIs share the same value for a field (e.g. duplicate serial numbers). */
export function expectNoDuplicates(cis: ConfigurationItem[], field: string): void {
  const values = cis.map((ci) => ci[field]);
  const duplicates = values.filter((v, i) => values.indexOf(v) !== i);
  expect(duplicates, `duplicate ${field} values`).toEqual([]);
}

export function activeCis(cis: ConfigurationItem[]): ConfigurationItem[] {
  return cis.filter((ci) => ci.status === "active");
}
