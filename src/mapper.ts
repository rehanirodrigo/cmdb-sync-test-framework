import type { ConnectorConfig, SourceDevice } from "./types.js";

export type MappedFields = Record<string, string | null>;

/** Should this device be synced at all, given the config's filters? */
export function isIncluded(device: SourceDevice, config: ConnectorConfig): boolean {
  const excluded = config.filters.excludeOperatingSystems.map((os) => os.toLowerCase());
  return !excluded.includes(device.operatingSystem.toLowerCase());
}

/** Turn a source device into CMDB fields using the config's field mappings. */
export function mapDevice(device: SourceDevice, config: ConnectorConfig): MappedFields {
  const mapped: MappedFields = {};
  for (const [cmdbField, sourceField] of Object.entries(config.fieldMappings)) {
    const value = (device as unknown as Record<string, unknown>)[sourceField];
    mapped[cmdbField] = value === undefined || value === null ? null : String(value).trim();
  }
  // Serial numbers are matched case-insensitively, so normalise them.
  if (typeof mapped.serial_number === "string") {
    mapped.serial_number = mapped.serial_number.toUpperCase();
  }
  return mapped;
}
