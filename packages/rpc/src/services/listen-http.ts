import type { Server } from "node:http";
import { Effect } from "effect";

/** Listens on `port` (loopback) and closes the server with the scope. Without a port the server is the host's. */
export function listenHttp(server: Server, port: number | undefined) {
  if (port === undefined) {
    return Effect.void;
  }
  return Effect.andThen(
    Effect.addFinalizer(() =>
      Effect.callback<void>((resume) => void server.close(() => resume(Effect.void))),
    ),
    Effect.callback<void, Error>((resume) => {
      const onError = (error: Error) => resume(Effect.fail(error));
      server.once("error", onError);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", onError);
        resume(Effect.void);
      });
      return Effect.sync(() => void server.off("error", onError));
    }),
  );
}
