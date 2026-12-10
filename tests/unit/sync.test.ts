// Sync logic tests with an in-memory fake source (no network, no WireMock).
// Fast enough to run on every commit.
import { describe, expect, test } from "vitest";
import { FakeCmdb } from "../../src/cmdb.js";
import { loadBaseConfig, mergeConfig } from "../../src/config.js";
import type { SourceClient } from "../../src/sourceClient.js";
import { runSync } from "../../src/sync.js";
import type { SourceDevice } from "../../src/types.js";
import { activeCis, expectNoDuplicates } from "../helpers/assertions.js";
import { buildDevice, buildDevices, tempCmdbFile } from "../helpers/builders.js";

/** A fake source that returns whatever devices the test gives it, and records calls. */
function fakeSource(devices: SourceDevice[]) {
  const calls: (string | undefined)[] = [];
  const source = {
    devices,
    calls,
    async fetchDevices(modifiedSince?: string) {
      calls.push(modifiedSince);
      return source.devices;
    },
  };
  return source as typeof source & SourceClient;
}

const config = loadBaseConfig("intune");

describe("full sync", () => {
  test("creates one CI per device", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const result = await runSync(fakeSource(buildDevices(10)), cmdb, config, { mode: "full" });
    expect(result.created).toBe(10);
    expect(cmdb.all()).toHaveLength(10);
  });

  test("is idempotent: running the same sync twice changes nothing", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource(buildDevices(10));
    await runSync(source, cmdb, config, { mode: "full" });
    const before = cmdb.all();

    const second = await runSync(source, cmdb, config, { mode: "full" });

    expect(second).toMatchObject({ created: 0, updated: 0, unchanged: 10, decommissioned: 0 });
    expect(cmdb.all()).toEqual(before);
  });

  test("matches serial numbers case-insensitively (no duplicate CI)", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource([buildDevice({ serialNumber: "abc123" })]);
    await runSync(source, cmdb, config, { mode: "full" });

    source.devices = [{ ...source.devices[0], serialNumber: "ABC123" }];
    await runSync(source, cmdb, config, { mode: "full" });

    expect(cmdb.all()).toHaveLength(1);
  });

  test("updates only the CI whose source record changed", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource(buildDevices(3));
    await runSync(source, cmdb, config, { mode: "full" });

    source.devices[1] = { ...source.devices[1], osVersion: "11.0.1" };
    const result = await runSync(source, cmdb, config, { mode: "full" });

    expect(result).toMatchObject({ updated: 1, unchanged: 2 });
    expect(cmdb.findBy("serial_number", source.devices[1].serialNumber)?.os_version).toBe("11.0.1");
  });

  test("retires CIs whose device has disappeared from the source", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource(buildDevices(3));
    await runSync(source, cmdb, config, { mode: "full" });

    const removed = source.devices.pop()!;
    const result = await runSync(source, cmdb, config, { mode: "full" });

    expect(result.decommissioned).toBe(1);
    expect(cmdb.findBy("serial_number", removed.serialNumber)?.status).toBe("retired");
    expect(activeCis(cmdb.all())).toHaveLength(2);
  });

  test("deletes instead of retiring when the customer config says so", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const deleting = mergeConfig(config, { decommissionAction: "delete" });
    const source = fakeSource(buildDevices(3));
    await runSync(source, cmdb, deleting, { mode: "full" });

    source.devices.pop();
    await runSync(source, cmdb, deleting, { mode: "full" });

    expect(cmdb.all()).toHaveLength(2);
  });

  test("skips devices excluded by the customer's filters", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const noPhones = mergeConfig(config, { filters: { excludeOperatingSystems: ["Android"] } });
    const devices = [buildDevice(), buildDevice({ operatingSystem: "Android" })];
    const result = await runSync(fakeSource(devices), cmdb, noPhones, { mode: "full" });

    expect(result).toMatchObject({ created: 1, skipped: 1 });
    expectNoDuplicates(cmdb.all(), "serial_number");
  });
});

describe("delta sync and the watermark", () => {
  test("asks the source only for changes since the last watermark", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource([
      buildDevice({ lastSyncDateTime: "2026-12-01T09:00:00Z" }),
      buildDevice({ lastSyncDateTime: "2026-12-01T10:00:00Z" }),
    ]);
    await runSync(source, cmdb, config, { mode: "delta" });
    await runSync(source, cmdb, config, { mode: "delta" });

    expect(source.calls).toEqual([undefined, "2026-12-01T10:00:00Z"]);
  });

  test("the watermark is the newest change seen, not the clock time", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const source = fakeSource([buildDevice({ lastSyncDateTime: "2026-12-01T10:00:00Z" })]);
    await runSync(source, cmdb, config, { mode: "delta", now: () => new Date("2026-12-02T00:00:00Z") });

    expect(cmdb.getWatermark("intune")).toBe("2026-12-01T10:00:00Z");
  });

  test("a failed fetch leaves the CMDB and watermark untouched", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    await runSync(fakeSource([buildDevice({ lastSyncDateTime: "2026-12-01T10:00:00Z" })]), cmdb, config, { mode: "delta" });
    const before = { cis: cmdb.all(), watermark: cmdb.getWatermark("intune") };

    const broken = fakeSource([]);
    broken.fetchDevices = async () => { throw new Error("source unavailable"); };
    await expect(runSync(broken, cmdb, config, { mode: "delta" })).rejects.toThrow("source unavailable");

    expect({ cis: cmdb.all(), watermark: cmdb.getWatermark("intune") }).toEqual(before);
  });

  test("a delta record marked retired retires its CI", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    const device = buildDevice();
    await runSync(fakeSource([device]), cmdb, config, { mode: "delta" });

    await runSync(fakeSource([{ ...device, managementState: "retired" }]), cmdb, config, { mode: "delta" });

    expect(cmdb.findBy("serial_number", device.serialNumber)?.status).toBe("retired");
  });
});
