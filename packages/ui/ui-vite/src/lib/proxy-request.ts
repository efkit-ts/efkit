import type { IncomingMessage, ServerResponse } from "node:http";
import { request } from "node:http";

/** Forwards a request to the application, headers intact so it sees the host the browser used. */
export function proxyRequest(port: number, incoming: IncomingMessage, outgoing: ServerResponse) {
  const forwarded = request(
    {
      host: "127.0.0.1",
      port,
      method: incoming.method,
      path: incoming.url,
      headers: incoming.headers,
    },
    (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    },
  );
  forwarded.once("error", (error) => {
    if (!outgoing.headersSent) {
      outgoing.writeHead(502, { "content-type": "text/plain" });
    }
    outgoing.end(`The Efkit application is not reachable: ${error.message}`);
  });
  outgoing.once("close", () => forwarded.destroy());
  incoming.pipe(forwarded);
}
