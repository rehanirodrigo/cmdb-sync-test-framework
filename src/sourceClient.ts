import type { SourceDevice } from "./types.js";

export interface SourceClientOptions {
  baseUrl: string;
  maxRetries?: number;
  timeoutMs?: number;
  /** Cap on how long we honour a Retry-After header (keeps tests fast). */
  maxRetryDelayMs?: number;
}

interface DevicePage {
  value: SourceDevice[];
  nextLink?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Client for the Intune-style source API.
 * - follows pagination (nextLink)
 * - retries on 429 (honouring Retry-After) and on 5xx / timeouts
 */
export class SourceClient {
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly maxRetryDelayMs: number;

  constructor(private readonly opts: SourceClientOptions) {
    this.maxRetries = opts.maxRetries ?? 3;
    this.timeoutMs = opts.timeoutMs ?? 5_000;
    this.maxRetryDelayMs = opts.maxRetryDelayMs ?? 2_000;
  }

  async fetchDevices(modifiedSince?: string): Promise<SourceDevice[]> {
    const first = new URL("/devices", this.opts.baseUrl);
    if (modifiedSince) first.searchParams.set("modifiedSince", modifiedSince);

    const devices: SourceDevice[] = [];
    let next: string | undefined = first.toString();
    while (next) {
      const page: DevicePage = await this.getWithRetry<DevicePage>(next);
      devices.push(...page.value);
      next = page.nextLink ? new URL(page.nextLink, this.opts.baseUrl).toString() : undefined;
    }
    return devices;
  }

  private async getWithRetry<T>(url: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (res.ok) return (await res.json()) as T;

        if (res.status === 429 || res.status >= 500) {
          const retryAfterSec = Number(res.headers.get("retry-after") ?? "1");
          lastError = new Error(`HTTP ${res.status} from ${url}`);
          if (attempt < this.maxRetries) {
            await sleep(Math.min(retryAfterSec * 1000, this.maxRetryDelayMs));
            continue;
          }
        } else {
          throw new Error(`HTTP ${res.status} from ${url} (not retryable)`);
        }
      } catch (err) {
        lastError = err;
        const retryable = err instanceof Error && (err.name === "TimeoutError" || err.name === "TypeError");
        if (!retryable || attempt >= this.maxRetries) throw err;
        await sleep(200);
      }
    }
    throw lastError;
  }
}
