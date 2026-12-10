// Small helper around the WireMock admin API (http://wiremock.org/docs/api/).
// It lets each test describe exactly how the fake source API should behave.
import type { SourceDevice } from "../../src/types.js";

export const WIREMOCK_URL = process.env.WIREMOCK_URL ?? "http://localhost:8089";

async function admin(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${WIREMOCK_URL}/__admin${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`WireMock admin ${method} ${path} -> ${res.status}: ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : undefined;
}

/** Remove all stubs, scenarios and recorded requests. Call before every test. */
export async function resetWireMock(): Promise<void> {
  await admin("POST", "/reset");
}

export async function isWireMockRunning(): Promise<boolean> {
  try {
    await fetch(`${WIREMOCK_URL}/__admin/health`);
    return true;
  } catch {
    return false;
  }
}

const json = (body: unknown, status = 200) => ({
  status,
  headers: { "Content-Type": "application/json" },
  jsonBody: body,
});

/**
 * Serve devices on GET /devices in pages, linked by nextLink.
 * If modifiedSince is given, the stub only matches requests that send that exact watermark.
 */
export async function stubDevices(
  devices: SourceDevice[],
  opts: { pageSize?: number; modifiedSince?: string } = {},
): Promise<void> {
  const pageSize = opts.pageSize ?? 100;
  const pages = Math.max(1, Math.ceil(devices.length / pageSize));
  const sinceParam = opts.modifiedSince
    ? { modifiedSince: { equalTo: opts.modifiedSince } }
    : { modifiedSince: { absent: true } };
  const sinceQuery = opts.modifiedSince ? `&modifiedSince=${encodeURIComponent(opts.modifiedSince)}` : "";

  for (let p = 1; p <= pages; p++) {
    const body: { value: SourceDevice[]; nextLink?: string } = {
      value: devices.slice((p - 1) * pageSize, p * pageSize),
    };
    if (p < pages) body.nextLink = `/devices?page=${p + 1}${sinceQuery}`;

    await admin("POST", "/mappings", {
      request: {
        method: "GET",
        urlPath: "/devices",
        queryParameters: { ...sinceParam, page: p === 1 ? { absent: true } : { equalTo: String(p) } },
      },
      response: json(body),
    });
  }
}

/**
 * First request to GET /devices fails with the given response, every later request succeeds.
 * Uses a WireMock "scenario" (a tiny state machine).
 */
export async function stubFailOnceThenDevices(
  failure: { status: number; retryAfterSec?: number; delayMs?: number },
  devices: SourceDevice[],
): Promise<void> {
  const failResponse: Record<string, unknown> = failure.delayMs
    ? { ...json({ value: devices }), fixedDelayMilliseconds: failure.delayMs }
    : {
        status: failure.status,
        headers: failure.retryAfterSec ? { "Retry-After": String(failure.retryAfterSec) } : {},
      };

  await admin("POST", "/mappings", {
    scenarioName: "fail-once",
    requiredScenarioState: "Started",
    newScenarioState: "recovered",
    request: { method: "GET", urlPath: "/devices" },
    response: failResponse,
  });
  await admin("POST", "/mappings", {
    scenarioName: "fail-once",
    requiredScenarioState: "recovered",
    request: { method: "GET", urlPath: "/devices" },
    response: json({ value: devices }),
  });
}

/** Every request to GET /devices returns this status (e.g. a vendor outage). */
export async function stubAlwaysFail(status: number): Promise<void> {
  await admin("POST", "/mappings", {
    request: { method: "GET", urlPath: "/devices" },
    response: { status },
  });
}

/** How many requests WireMock received for GET /devices. */
export async function countDeviceRequests(): Promise<number> {
  const res = await admin("POST", "/requests/count", { method: "GET", urlPath: "/devices" });
  return res.count;
}

/** The query parameters of every GET /devices request received, in order. */
export async function receivedDeviceQueries(): Promise<Record<string, string>[]> {
  const res = await admin("GET", "/requests");
  return (res.requests as any[])
    .map((r) => new URL(r.request.absoluteUrl))
    .filter((u) => u.pathname === "/devices")
    .reverse() // WireMock returns newest first
    .map((u) => Object.fromEntries(u.searchParams));
}
