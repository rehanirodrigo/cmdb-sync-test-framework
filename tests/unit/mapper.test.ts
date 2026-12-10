import { describe, expect, test } from "vitest";
import { loadBaseConfig, mergeConfig } from "../../src/config.js";
import { isIncluded, mapDevice } from "../../src/mapper.js";
import { buildDevice } from "../helpers/builders.js";

const base = loadBaseConfig("intune");

describe("mapDevice", () => {
  test("maps every configured source field to its CMDB field", () => {
    const device = buildDevice({ deviceName: "LAPTOP-A", serialNumber: "SN1", operatingSystem: "macOS" });
    const fields = mapDevice(device, base);
    expect(fields).toMatchObject({ name: "LAPTOP-A", serial_number: "SN1", os: "macOS" });
  });

  test("upper-cases serial numbers so matching is case-insensitive", () => {
    expect(mapDevice(buildDevice({ serialNumber: "abc123" }), base).serial_number).toBe("ABC123");
  });

  test("trims stray whitespace from source values", () => {
    expect(mapDevice(buildDevice({ deviceName: "  LAPTOP-B  " }), base).name).toBe("LAPTOP-B");
  });

  test("keeps a missing user as null rather than the text 'null'", () => {
    expect(mapDevice(buildDevice({ userPrincipalName: null }), base).assigned_to).toBeNull();
  });

  test("adds extra fields when a customer maps them", () => {
    const config = mergeConfig(base, { fieldMappings: { last_checkin: "lastSyncDateTime" } });
    const fields = mapDevice(buildDevice({ lastSyncDateTime: "2026-12-01T10:00:00Z" }), config);
    expect(fields.last_checkin).toBe("2026-12-01T10:00:00Z");
  });
});

describe("isIncluded (filters)", () => {
  const config = mergeConfig(base, { filters: { excludeOperatingSystems: ["Android"] } });

  test.each([
    ["Windows", true],
    ["Android", false],
    ["android", false], // case-insensitive
  ])("operating system %s -> included: %s", (os, expected) => {
    expect(isIncluded(buildDevice({ operatingSystem: os }), config)).toBe(expected);
  });
});
