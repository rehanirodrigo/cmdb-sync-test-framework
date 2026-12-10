import { describe, expect, test } from "vitest";
import {
  listCustomers, loadBaseConfig, loadEffectiveConfig, mergeConfig, validateConfig,
} from "../../src/config.js";

describe("every config file in the repo is valid", () => {
  test("base intune config", () => {
    expect(validateConfig(loadBaseConfig("intune"))).toEqual([]);
  });

  // Discovered from the folders, so a new customer is tested automatically.
  test.each(listCustomers())("customer %s: effective intune config", (customer) => {
    expect(() => loadEffectiveConfig("intune", customer)).not.toThrow();
  });
});

describe("mergeConfig (customer override on top of base)", () => {
  const base = loadBaseConfig("intune");

  test("override value wins", () => {
    expect(mergeConfig(base, { decommissionAction: "delete" }).decommissionAction).toBe("delete");
  });

  test("base values the override doesn't mention are kept", () => {
    const merged = mergeConfig(base, { decommissionAction: "delete" });
    expect(merged.fieldMappings).toEqual(base.fieldMappings);
    expect(merged.matchKey).toBe(base.matchKey);
  });

  test("nested objects merge key by key", () => {
    const merged = mergeConfig(base, { fieldMappings: { last_checkin: "lastSyncDateTime" } });
    expect(merged.fieldMappings).toEqual({ ...base.fieldMappings, last_checkin: "lastSyncDateTime" });
  });

  test("arrays are replaced, not appended", () => {
    const withList = mergeConfig(base, { filters: { excludeOperatingSystems: ["iOS"] } });
    const replaced = mergeConfig(withList, { filters: { excludeOperatingSystems: ["Linux"] } });
    expect(replaced.filters.excludeOperatingSystems).toEqual(["Linux"]);
  });

  test("merging does not change the base object", () => {
    const before = JSON.stringify(base);
    mergeConfig(base, { fieldMappings: { extra: "id" } });
    expect(JSON.stringify(base)).toBe(before);
  });
});

describe("validateConfig catches common mistakes", () => {
  const base = loadBaseConfig("intune");

  test("a typo in a source field name", () => {
    const bad = mergeConfig(base, { fieldMappings: { name: "devicename" } });
    expect(validateConfig(bad).join()).toMatch(/fieldMappings/);
  });

  test("an unknown decommission action", () => {
    expect(validateConfig({ ...base, decommissionAction: "archive" }).join()).toMatch(/decommissionAction/);
  });

  test("a match key that isn't mapped", () => {
    expect(validateConfig({ ...base, matchKey: "asset_tag" }).join()).toMatch(/matchKey/);
  });

  test("an unexpected top-level setting", () => {
    expect(validateConfig({ ...base, retries: 5 }).join()).toMatch(/additional properties/);
  });
});
