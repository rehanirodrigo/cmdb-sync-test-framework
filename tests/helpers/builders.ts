import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SourceDevice } from "../../src/types.js";

let counter = 0;

/** Build one realistic source device. Override only the fields a test cares about. */
export function buildDevice(overrides: Partial<SourceDevice> = {}): SourceDevice {
  counter++;
  const n = String(counter).padStart(5, "0");
  return {
    id: `dev-${n}`,
    deviceName: `LAPTOP-${n}`,
    serialNumber: `SN${n}`,
    operatingSystem: "Windows",
    osVersion: "10.0.22631",
    userPrincipalName: `user${n}@example.com`,
    lastSyncDateTime: "2026-12-01T00:00:00Z",
    managementState: "managed",
    ...overrides,
  };
}

/** Build many devices. Each gets a unique id and serial number. */
export function buildDevices(count: number, overrides: Partial<SourceDevice> = {}): SourceDevice[] {
  return Array.from({ length: count }, () => buildDevice(overrides));
}

/** A fresh, empty CMDB file path for one test (no shared state between tests). */
export function tempCmdbFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmdb-"));
  return path.join(dir, "cmdb.json");
}
