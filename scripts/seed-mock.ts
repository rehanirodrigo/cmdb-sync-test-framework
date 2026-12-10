// Load sample devices into the running WireMock, so you can try a sync by hand or run k6.
//   npm run mock:start   (terminal 1)
//   npm run mock:seed    (terminal 2), then: npm run sync -- --mode full --customer acme-mining
import { buildDevices } from "../tests/helpers/builders.js";
import { resetWireMock, stubDevices } from "../tests/helpers/wiremock.js";

const count = Number(process.argv[2] ?? 300);
const devices = buildDevices(count).map((d, i) => ({
  ...d,
  operatingSystem: ["Windows", "macOS", "Android", "iOS", "Linux"][i % 5],
}));

await resetWireMock();
await stubDevices(devices, { pageSize: 100 });
console.log(`WireMock is serving ${count} devices on GET /devices (100 per page).`);
