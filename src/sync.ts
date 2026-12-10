import type { FakeCmdb } from "./cmdb.js";
import { isIncluded, mapDevice } from "./mapper.js";
import type { SourceClient } from "./sourceClient.js";
import type { ConnectorConfig, SyncResult } from "./types.js";

export interface SyncOptions {
  mode: "full" | "delta";
  now?: () => Date;
}

/**
 * Sync devices from the source into the CMDB.
 *
 * Design rules the tests check:
 * - Idempotent: running the same sync twice creates no duplicates and changes nothing.
 * - Matching: existing CIs are found by config.matchKey (e.g. serial_number).
 * - Full sync: CIs from this source that are no longer in the source are decommissioned.
 * - Delta sync: only fetches records changed since the stored watermark.
 * - The watermark only moves forward after the whole run succeeds.
 */
export async function runSync(
  source: SourceClient,
  cmdb: FakeCmdb,
  config: ConnectorConfig,
  opts: SyncOptions,
): Promise<SyncResult> {
  const now = (opts.now ?? (() => new Date()))().toISOString();
  const watermark = opts.mode === "delta" ? cmdb.getWatermark(config.connector) : undefined;

  // If fetching fails, we throw before touching the CMDB or the watermark.
  const devices = await source.fetchDevices(watermark);

  const result: SyncResult = {
    mode: opts.mode, fetched: devices.length,
    created: 0, updated: 0, unchanged: 0, skipped: 0, decommissioned: 0,
  };
  const seenSourceIds = new Set<string>();
  let newestChange = watermark ?? "";

  for (const device of devices) {
    if (device.lastSyncDateTime > newestChange) newestChange = device.lastSyncDateTime;
    if (!isIncluded(device, config)) { result.skipped++; continue; }

    seenSourceIds.add(device.id);
    const fields = mapDevice(device, config);
    const existing = cmdb.findBy(config.matchKey, fields[config.matchKey] ?? null);

    if (device.managementState === "retired") {
      if (existing && decommission(cmdb, existing.sys_id, config)) result.decommissioned++;
      continue;
    }

    if (!existing) {
      cmdb.insert({ ...fields, source: config.connector, source_id: device.id, status: "active", last_seen: now });
      result.created++;
      continue;
    }

    const changed = Object.entries(fields).some(([k, v]) => existing[k] !== v) || existing.status !== "active";
    if (changed) {
      cmdb.update(existing.sys_id, { ...fields, status: "active", source_id: device.id, last_seen: now });
      result.updated++;
    } else {
      result.unchanged++;
    }
  }

  // A full sync sees everything, so anything from this source we didn't see is gone.
  if (opts.mode === "full") {
    for (const ci of cmdb.all()) {
      if (ci.source === config.connector && ci.status === "active" && !seenSourceIds.has(ci.source_id)) {
        if (decommission(cmdb, ci.sys_id, config)) result.decommissioned++;
      }
    }
  }

  if (newestChange) cmdb.setWatermark(config.connector, newestChange);
  cmdb.save();
  return result;
}

function decommission(cmdb: FakeCmdb, sysId: string, config: ConnectorConfig): boolean {
  const ci = cmdb.all().find((c) => c.sys_id === sysId);
  if (!ci) return false;
  if (config.decommissionAction === "delete") {
    cmdb.remove(sysId);
    return true;
  }
  if (ci.status === "retired") return false;
  cmdb.update(sysId, { status: "retired" });
  return true;
}
