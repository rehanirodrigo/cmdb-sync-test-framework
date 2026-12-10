// Golden-file tests: for each customer, a fixed sample input must always map to the
// same expected CMDB output. If an engine change alters any customer's result, this fails.
//
// To create or deliberately update the expected files after an intended change:
//   UPDATE_GOLDEN=1 npm run test:unit
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { listCustomers, loadEffectiveConfig } from "../../src/config.js";
import { isIncluded, mapDevice } from "../../src/mapper.js";
import type { SourceDevice } from "../../src/types.js";

const GOLDEN_DIR = path.resolve(import.meta.dirname, "../../fixtures-data/golden");
const INPUT = path.join(GOLDEN_DIR, "input.devices.json");
const update = process.env.UPDATE_GOLDEN === "1";

describe("golden output per customer", () => {
  const input: SourceDevice[] = JSON.parse(fs.readFileSync(INPUT, "utf8"));

  test.each(listCustomers())("%s", (customer) => {
    const config = loadEffectiveConfig("intune", customer);
    const actual = input.filter((d) => isIncluded(d, config)).map((d) => mapDevice(d, config));
    const expectedFile = path.join(GOLDEN_DIR, customer, "expected.cmdb.json");

    if (update || !fs.existsSync(expectedFile)) {
      fs.mkdirSync(path.dirname(expectedFile), { recursive: true });
      fs.writeFileSync(expectedFile, JSON.stringify(actual, null, 2) + "\n");
      if (!update) throw new Error(`Created ${expectedFile}. Review it, commit it, then re-run.`);
    }
    expect(actual).toEqual(JSON.parse(fs.readFileSync(expectedFile, "utf8")));
  });
});
