import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { connect } from "node:net";

/**
 * Tunnels a protocol upgrade (a WebSocket) to the application: the request line and headers are
 * replayed on a TCP connection to the worker, then both sockets are piped, so the handshake
 * answer and every frame pass through untouched.
 */
export function proxyUpgrade(
  port: number,
  incoming: IncomingMessage,
  socket: Duplex,
  head: Buffer,
) {
  const upstream = connect(port, "127.0.0.1", () => {
    const headers = incoming.rawHeaders.reduce(
      (lines, value, index) => (index % 2 ? lines + `: ${value}\r\n` : lines + value),
      "",
    );
    upstream.write(`${incoming.method} ${incoming.url} HTTP/1.1\r\n${headers}\r\n`);
    upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.once("error", close);
  socket.once("error", close);
  upstream.once("close", () => socket.destroy());
  socket.once("close", () => upstream.destroy());
}
