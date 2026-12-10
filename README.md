# Asset-sync practice project: mini sync engine + automated tests

A small, working model of an IT asset integration platform that syncs device data into a CMDB:

```
Fake Intune API (WireMock)  ->  sync engine  ->  fake CMDB (JSON file)
   devices, pages, 429s,        maps fields,      CIs with status,
   timeouts, outages            matches, retires   watermark for delta sync
```

The **sync engine is deliberately small**. The point of the project is the **test suite around it**,
built the way you would set up testing on a real integration platform: layered, repeatable, driven by config, and running in CI.

## What's covered

| Test layer | File | What it proves |
|---|---|---|
| Unit: mapping | `tests/unit/mapper.test.ts` | Source fields map to CMDB fields; serials normalised; filters work |
| Unit: config | `tests/unit/config.test.ts` | Every base + customer config passes JSON Schema; merge rules are correct; common mistakes are caught |
| Golden files | `tests/unit/golden.test.ts` | Each customer's config turns a fixed input into the expected CMDB output |
| Unit: sync logic | `tests/unit/sync.test.ts` | Idempotency, updates, decommissioning, delta watermark, nothing changes on failure |
| End-to-end | `tests/e2e/intune-sync.e2e.test.ts` | Real HTTP via WireMock: pagination, 429 retry, timeout retry, outage, delta, decommission |
| Performance (starter) | `perf/source-api-load.js` | k6 scenario with thresholds (exercise) |

40 tests in total. Breaking the matching logic on purpose (so every sync inserts new CIs) makes
8 of them fail, which shows the tests catch real duplicate bugs.

## Setup on Windows

1. Install **Node.js 22 LTS** (nodejs.org).
2. Install **Java 21** (for example Eclipse Temurin from adoptium.net). The `wiremock` npm package runs the WireMock jar.
   Check with: `java -version`
3. In this folder:
   ```
   npm install
   npm test                 # unit, config and golden-file tests (no WireMock needed)
   ```
4. End-to-end tests, using two terminals:
   ```
   npm run mock:start       # terminal 1: WireMock on http://localhost:8089
   npm run test:e2e         # terminal 2
   ```
5. Try a sync by hand:
   ```
   npm run mock:seed                                   # serve 300 sample devices
   npm run sync -- --mode full --customer acme-mining  # run it twice: second run changes nothing
   ```

## Project layout

```
src/
  sourceClient.ts   calls the source API: pagination, retries on 429/5xx/timeouts
  mapper.ts         field mapping + filters, driven by config
  sync.ts           full/delta sync, matching, idempotency, decommissioning, watermark
  cmdb.ts           fake CMDB (stands in for ServiceNow or another ITSM tool)
  config.ts         base + customer override merge, JSON Schema validation
configs/
  base/intune.json                      default connector config
  customers/<name>/intune.override.json only what's different for that customer
schemas/connector-config.schema.json    rules every effective config must follow
fixtures-data/golden/                   sample input + expected output per customer
tests/
  helpers/builders.ts     buildDevice() / buildDevices(): no hardcoded test data
  helpers/wiremock.ts     stub pages, 429-then-OK, slow responses, outages; inspect requests
  helpers/assertions.ts   expectNoDuplicates() and similar reusable checks
  unit/  e2e/
perf/               k6 starter
docs/decisions/     decision records (why we chose each tool)
.github/workflows/  GitHub Actions pipeline
azure-pipelines.yml same pipeline for Azure DevOps (stages + published test results)
```

## Adding a customer (try it)

1. Create `configs/customers/<new-customer>/intune.override.json` with only what's different.
2. Run `npm test`. The config test and golden-file test pick up the new folder automatically.
   The first golden run creates `expected.cmdb.json`. **Review it**, then commit it.
3. After an intended mapping change, refresh the expected files with
   `UPDATE_GOLDEN=1 npm test`, then review the diff in Git before committing.
   On Windows PowerShell: `$env:UPDATE_GOLDEN=1; npm test`

## Exercises (in a sensible order)

1. **Read every test** and match it to the concepts: idempotency, delta sync, watermark, decommission, backpressure.
2. **Break the code on purpose** (for example, remove `.toUpperCase()` in `mapper.ts`) and see which tests fail and why.
3. **Add a test:** a device whose serial number changes case *and* OS version in the same run.
4. **Add an edge case:** two devices arrive with the *same* `lastSyncDateTime` as the watermark. Should the next
   delta include them? (Boundary analysis: a classic time-ordering problem.)
5. **k6:** install k6, run `npm run mock:seed`, then `k6 run perf/source-api-load.js`. Then add 429 faults.
6. **Contract testing (Pact):** add `@pact-foundation/pact` and write a consumer test for `SourceClient`
   describing the `/devices` response it expects.
7. **A second connector:** add a Lansweeper-style source with different field names. Reuse the builders, the WireMock
   helpers and the config pattern, and notice how much is already done.
8. **CI relationships:** add "assigned to user" links between device CIs and user CIs, and test that they're
   removed when a device is retired.
9. **Run it in CI:** fork the repo and check the GitHub Actions run is green.
