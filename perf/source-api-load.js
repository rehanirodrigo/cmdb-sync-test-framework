// k6 load test (exercise starter). Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/
//
// Example target: 360,000 records/hour = 100 records/second.
// With 100 records per page, that is about 1 page request/second at minimum.
// This script pushes well past that against the fake API, to practise k6 syntax:
// scenarios, arrival rates, checks and thresholds.
//
// Run (with WireMock running and devices stubbed):  k6 run perf/source-api-load.js
import http from "k6/http";
import { check } from "k6";

const BASE_URL = __ENV.SOURCE_API_URL || "http://localhost:8089";

export const options = {
  scenarios: {
    steady_pages: {
      executor: "ramping-arrival-rate", // requests per second, independent of response time
      startRate: 1,
      timeUnit: "1s",
      preAllocatedVUs: 20,
      stages: [
        { target: 5, duration: "30s" },  // warm up
        { target: 20, duration: "1m" },  // well above the ~1 page/s target
        { target: 0, duration: "15s" },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],   // under 1% errors
    http_req_duration: ["p(95)<500"], // 95% of requests under 500 ms
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/devices`);
  check(res, {
    "status is 200": (r) => r.status === 200,
    "page has devices": (r) => Array.isArray(r.json("value")),
  });
}

// EXERCISE: add a scenario where WireMock returns 429 for a share of requests
// (look up WireMock "chance" / random faults, or use a scenario) and measure how
// throughput changes. That is the start of a backpressure test.
