import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ConfigurationItem } from "./types.js";

interface CmdbState {
  cis: ConfigurationItem[];
  watermarks: Record<string, string>; // connector -> last successful delta timestamp
}

/**
 * A tiny fake CMDB stored in a JSON file.
 * In the real world this would be a CMDB such as ServiceNow behind a REST API.
 */
export class FakeCmdb {
  private state: CmdbState;

  constructor(private readonly file: string) {
    this.state = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, "utf8"))
      : { cis: [], watermarks: {} };
  }

  save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }

  all(): ConfigurationItem[] {
    return this.state.cis.map((ci) => ({ ...ci }));
  }

  findBy(field: string, value: string | null): ConfigurationItem | undefined {
    return this.state.cis.find((ci) => ci[field] === value);
  }

  insert(fields: Omit<ConfigurationItem, "sys_id">): ConfigurationItem {
    const ci = { sys_id: randomUUID(), ...fields } as ConfigurationItem;
    this.state.cis.push(ci);
    return ci;
  }

  update(sysId: string, fields: Partial<ConfigurationItem>): void {
    const ci = this.state.cis.find((c) => c.sys_id === sysId);
    if (!ci) throw new Error(`CI ${sysId} not found`);
    Object.assign(ci, fields);
  }

  remove(sysId: string): void {
    this.state.cis = this.state.cis.filter((c) => c.sys_id !== sysId);
  }

  getWatermark(connector: string): string | undefined {
    return this.state.watermarks[connector];
  }

  setWatermark(connector: string, value: string): void {
    this.state.watermarks[connector] = value;
  }
}
