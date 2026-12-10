// Run a sync by hand against the mock API:
//   npm run sync -- --mode full --customer acme-mining
import path from "node:path";
import { FakeCmdb } from "./cmdb.js";
import { loadEffectiveConfig } from "./config.js";
import { SourceClient } from "./sourceClient.js";
import { runSync } from "./sync.js";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const mode = arg("mode", "full") as "full" | "delta";
const customer = arg("customer", "default");
const baseUrl = process.env.SOURCE_API_URL ?? "http://localhost:8089";

const config = loadEffectiveConfig("intune", customer);
const cmdb = new FakeCmdb(path.resolve("data", `cmdb-${customer}.json`));
const result = await runSync(new SourceClient({ baseUrl }), cmdb, config, { mode });
console.log(JSON.stringify(result, null, 2));
