# 0001 — Test stack for the sync engine

**Status:** accepted · **Date:** 2026-12-02

## Context
The sync engine reads devices from vendor APIs and writes CIs to a CMDB. We need tests that are
fast on every commit, repeatable (no dependence on vendor sandboxes), and able to simulate vendor
failures such as rate limits and timeouts.

## Options considered
- **Language:** Python + pytest vs TypeScript + Vitest (same as the developers).
- **Vendor API simulation:** in-code mocks only vs WireMock as a real HTTP server.

## Decision
- TypeScript + **Vitest**, so developers can read, write and maintain the tests.
- **In-memory fakes** for unit-level sync logic (fast, no network).
- **WireMock** for end-to-end tests: real HTTP, pagination, 429s, timeouts and outages.
- **JSON Schema (Ajv)** to validate every connector and customer config file.
- **Golden files** per customer to catch unintended mapping changes.

## Consequences
- Test code is written in TypeScript, the same language as the product code.
- End-to-end tests need Java (for the WireMock npm package) or Docker in CI.
- Adding a customer folder automatically adds config and golden-file tests.
