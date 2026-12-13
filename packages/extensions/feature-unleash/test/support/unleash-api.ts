import { createServer, type Server } from "node:http";
import type { Feature } from "./rollout.js";

export interface UnleashApi {
  /** The API URL the client connects to. */
  readonly url: string;
  /** Each request the client made: its path and the authorization it sent. */
  readonly requests: { readonly path: string; readonly authorization: string | undefined }[];
  /** Serves `features` the next time the client reads them. */
  serve(features: readonly Feature[]): void;
  /** Answers every later read with `status`. */
  reject(status: number): void;
}

/** Runs `test` against a local Unleash API: the client's polling endpoint, on a port of its own. */
export async function withUnleashApi<T>(test: (api: UnleashApi) => Promise<T>): Promise<T> {
  let features: readonly Feature[] = [];
  let status = 200;
  let version = 0;
  const requests: UnleashApi["requests"] = [];
  const server: Server = createServer((request, response) => {
    requests.push({
      path: request.url ?? "",
      authorization: request.headers.authorization,
    });
    if (!request.url?.startsWith("/api/client/features")) {
      response.end();
      return;
    }
    if (status !== 200) {
      response.statusCode = status;
      response.end();
      return;
    }
    if (request.headers["if-none-match"] === `"v${version}"`) {
      response.statusCode = 304;
      response.end();
      return;
    }
    response.setHeader("etag", `"v${version}"`);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ version, features }));
  });
  try {
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
    });
    return await test({
      url: `http://127.0.0.1:${port}/api/`,
      requests,
      serve(next) {
        features = next;
        version++;
      },
      reject(code) {
        status = code;
      },
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
