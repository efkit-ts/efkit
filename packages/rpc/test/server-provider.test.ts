import { createModuleApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, createToken } from "@efkit/core";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { serverProvider } from "../src/services/server-provider.js";

class FakeServer {
  constructor(readonly port: number) {}
}

it("serverProvider resolves a generator's options and the server it returns", async () => {
  const Settings = createToken<{ readonly port: number }>("settings");
  const Adapter = createToken<{ readonly port: number; readonly timeout: number }>("adapter");
  @Module()
  @UseLayer(Settings, { port: 7000 })
  @UseLayer(
    serverProvider(
      Adapter,
      function* () {
        return { connection: new FakeServer((yield* serviceKey(Settings)).port), timeout: 1 };
      },
      {
        name: "fakeServer",
        required: true,
        accepts: (value): value is FakeServer => value instanceof FakeServer,
        make: (options, connection) => ({ port: connection!.port, timeout: options.timeout! }),
      },
    ),
  )
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* createModuleApplication(Root);
        expect(app.get(Adapter)).toEqual({ port: 7000, timeout: 1 });
      }),
    ),
  );
});
