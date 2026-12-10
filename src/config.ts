import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import type { ConnectorConfig } from "./types.js";

const ROOT = path.resolve(import.meta.dirname, "..");
export const CONFIG_DIR = path.join(ROOT, "configs");
const SCHEMA_PATH = path.join(ROOT, "schemas", "connector-config.schema.json");

const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));

const ajv = new Ajv({ allErrors: true });
const validateFull = ajv.compile(readJson(SCHEMA_PATH));

/** Validate a complete (effective) config. Returns a list of error messages. */
export function validateConfig(config: unknown): string[] {
  if (!validateFull(config)) {
    return (validateFull.errors ?? []).map((e) => `${e.instancePath || "(root)"} ${e.message}`);
  }
  // A rule JSON Schema can't express: the match key must be one of the mapped fields.
  const c = config as ConnectorConfig;
  if (!(c.matchKey in c.fieldMappings)) {
    return [`/matchKey "${c.matchKey}" is not a mapped CMDB field`];
  }
  return [];
}

/**
 * Merge a customer override on top of a base config.
 * Rules: objects merge key by key, override wins; arrays and scalars are replaced.
 */
export function mergeConfig<T>(base: T, override: unknown): T {
  if (override === undefined) return base;
  if (Array.isArray(base) || typeof base !== "object" || base === null) return override as T;
  if (typeof override !== "object" || override === null || Array.isArray(override)) return override as T;
  const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override)) {
    result[key] = mergeConfig((base as Record<string, unknown>)[key], value);
  }
  return result as T;
}

export function loadBaseConfig(connector: string): ConnectorConfig {
  return readJson(path.join(CONFIG_DIR, "base", `${connector}.json`));
}

export function listCustomers(): string[] {
  return fs.readdirSync(path.join(CONFIG_DIR, "customers")).sort();
}

/** Base config + the customer's override (if any), validated. */
export function loadEffectiveConfig(connector: string, customer = "default"): ConnectorConfig {
  const base = loadBaseConfig(connector);
  const overrideFile = path.join(CONFIG_DIR, "customers", customer, `${connector}.override.json`);
  const effective = fs.existsSync(overrideFile) ? mergeConfig(base, readJson(overrideFile)) : base;
  const errors = validateConfig(effective);
  if (errors.length) {
    throw new Error(`Invalid config for ${connector}/${customer}: ${errors.join("; ")}`);
  }
  return effective;
}
