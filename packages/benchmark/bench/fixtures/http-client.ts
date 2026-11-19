import { Agent, request } from "node:http";
import type { OutgoingHttpHeaders } from "node:http";

interface RequestOptions {
  readonly method?: string;
  readonly headers?: OutgoingHttpHeaders;
  readonly body?: string;
  readonly signal?: AbortSignal;
}

export class ComparisonHttpClient implements Disposable {
  readonly #agent = new Agent({ keepAlive: true, maxSockets: 1, maxFreeSockets: 1 });
  readonly #url: URL;

  constructor(url: string) {
    this.#url = new URL(url);
  }

  request(path: string, options?: RequestOptions): Promise<string> {
    return new Promise((resolve, reject) => {
      const body = options?.body;
      const pending = request(
        new URL(path, this.#url),
        {
          agent: this.#agent,
          method: options?.method ?? "GET",
          headers: {
            ...options?.headers,
            ...(body === undefined ? {} : { "content-length": Buffer.byteLength(body) }),
          },
          signal: options?.signal ?? AbortSignal.timeout(10_000),
        },
        (response) => {
          let text = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => {
            text += chunk;
          });
          response.once("error", reject);
          response.once("end", () => {
            if (response.statusCode !== 200) {
              reject(new Error(`HTTP ${response.statusCode} for ${path}: ${text}`));
            } else {
              resolve(text);
            }
          });
        },
      );
      pending.once("error", reject);
      pending.end(body);
    });
  }

  [Symbol.dispose](): void {
    this.#agent.destroy();
  }
}
