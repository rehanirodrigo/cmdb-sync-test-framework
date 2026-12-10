// End-to-end tests: real HTTP calls to a fake Intune API (WireMock) -> sync -> CMDB.
// Start WireMock first:  npm run mock:start   (in a second terminal)
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { FakeCmdb } from "../../src/cmdb.js";
import { loadEffectiveConfig } from "../../src/config.js";
import { SourceClient } from "../../src/sourceClient.js";
import { runSync } from "../../src/sync.js";
import { activeCis, expectNoDuplicates } from "../helpers/assertions.js";
import { buildDevice, buildDevices, tempCmdbFile } from "../helpers/builders.js";
import {
  WIREMOCK_URL, countDeviceRequests, isWireMockRunning, receivedDeviceQueries,
  resetWireMock, stubAlwaysFail, stubDevices, stubFailOnceThenDevices,
} from "../helpers/wiremock.js";

const config = loadEffectiveConfig("intune", "default");
const newSource = () =>
  new SourceClient({ baseUrl: WIREMOCK_URL, timeoutMs: 500, maxRetries: 2, maxRetryDelayMs: 100 });

beforeAll(async () => {
  if (!(await isWireMockRunning())) {
    throw new Error(`WireMock is not running at ${WIREMOCK_URL}. Start it with: npm run mock:start`);
  }
});

beforeEach(resetWireMock);

describe("Intune -> CMDB end-to-end", () => {
  test("initial full sync follows every page and creates one CI per device", async () => {
    const devices = buildDevices(250);
    await stubDevices(devices, { pageSize: 100 }); // 3 pages
    const cmdb = new FakeCmdb(tempCmdbFile());

    const result = await runSync(newSource(), cmdb, config, { mode: "full" });

    expect(result).toMatchObject({ fetched: 250, created: 250 });
    expect(cmdb.all()).toHaveLength(250);
    expectNoDuplicates(cmdb.all(), "serial_number");
    expect(await countDeviceRequests()).toBe(3);
  });

  test("re-running the same sync creates no duplicate CIs", async () => {
    await stubDevices(buildDevices(120), { pageSize: 50 });
    const cmdb = new FakeCmdb(tempCmdbFile());

    await runSync(newSource(), cmdb, config, { mode: "full" });
    const second = await runSync(newSource(), cmdb, config, { mode: "full" });

    expect(second).toMatchObject({ created: 0, updated: 0, unchanged: 120 });
    expect(cmdb.all()).toHaveLength(120);
    expectNoDuplicates(cmdb.all(), "serial_number");
  });

  test("recovers from a 429 rate limit without losing records", async () => {
    await stubFailOnceThenDevices({ status: 429, retryAfterSec: 1 }, buildDevices(40));
    const cmdb = new FakeCmdb(tempCmdbFile());

    const result = await runSync(newSource(), cmdb, config, { mode: "full" });

    expect(result.created).toBe(40);
    expect(await countDeviceRequests()).toBe(2); // one 429, one retry
  });

  test("recovers from a slow response that times out", async () => {
    await stubFailOnceThenDevices({ status: 200, delayMs: 1500 }, buildDevices(5));
    const cmdb = new FakeCmdb(tempCmdbFile());

    const result = await runSync(newSource(), cmdb, config, { mode: "full" });

    expect(result.created).toBe(5);
  });

  test("a vendor outage fails the sync and leaves the CMDB untouched", async () => {
    const cmdb = new FakeCmdb(tempCmdbFile());
    await stubDevices(buildDevices(10));
    await runSync(newSource(), cmdb, config, { mode: "delta" });
    const before = { cis: cmdb.all(), watermark: cmdb.getWatermark("intune") };

    await resetWireMock();
    await stubAlwaysFail(503);

    await expect(runSync(newSource(), cmdb, config, { mode: "delta" })).rejects.toThrow(/503/);
    expect({ cis: cmdb.all(), watermark: cmdb.getWatermark("intune") }).toEqual(before);
    expect(await countDeviceRequests()).toBe(3); // first try + 2 retries
  });

  test("delta sync sends the watermark and applies only the changes", async () => {
    const devices = buildDevices(5, { lastSyncDateTime: "2026-12-01T09:00:00Z" });
    await stubDevices(devices);
    const cmdb = new FakeCmdb(tempCmdbFile());
    await runSync(newSource(), cmdb, config, { mode: "delta" });

    const changed = { ...devices[2], osVersion: "11.0.1", lastSyncDateTime: "2026-12-01T12:00:00Z" };
    await stubDevices([changed], { modifiedSince: "2026-12-01T09:00:00Z" });
    const result = await runSync(newSource(), cmdb, config, { mode: "delta" });

    expect((await receivedDeviceQueries()).at(-1)).toEqual({ modifiedSince: "2026-12-01T09:00:00Z" });
    expect(result).toMatchObject({ fetched: 1, updated: 1 });
    expect(cmdb.findBy("serial_number", changed.serialNumber)?.os_version).toBe("11.0.1");
    expect(cmdb.getWatermark("intune")).toBe("2026-12-01T12:00:00Z");
  });

  test("a device removed from the source is retired on the next full sync", async () => {
    const devices = [buildDevice(), buildDevice(), buildDevice()];
    await stubDevices(devices);
    const cmdb = new FakeCmdb(tempCmdbFile());
    await runSync(newSource(), cmdb, config, { mode: "full" });

    await resetWireMock();
    await stubDevices(devices.slice(0, 2));
    const result = await runSync(newSource(), cmdb, config, { mode: "full" });

    expect(result.decommissioned).toBe(1);
    expect(cmdb.findBy("serial_number", devices[2].serialNumber)?.status).toBe("retired");
    expect(activeCis(cmdb.all())).toHaveLength(2);
  });
});
