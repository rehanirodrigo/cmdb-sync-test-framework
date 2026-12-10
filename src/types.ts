// A device as the source system (Intune-style API) returns it.
export interface SourceDevice {
  id: string;
  deviceName: string;
  serialNumber: string;
  operatingSystem: string;
  osVersion: string;
  userPrincipalName: string | null;
  lastSyncDateTime: string; // ISO timestamp, used for delta sync
  managementState: "managed" | "retired";
}

// A Configuration Item (CI) as stored in the CMDB.
export interface ConfigurationItem {
  sys_id: string;
  source: string;
  source_id: string;
  status: "active" | "retired";
  last_seen: string;
  [field: string]: string | null;
}

export interface ConnectorConfig {
  connector: string;
  matchKey: string; // CMDB field used to find an existing CI (e.g. serial_number)
  fieldMappings: Record<string, string>; // CMDB field -> source field
  filters: { excludeOperatingSystems: string[] };
  decommissionAction: "retire" | "delete";
}

export interface SyncResult {
  mode: "full" | "delta";
  fetched: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  decommissioned: number;
}
