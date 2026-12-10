import type { HttpUse } from "@efkit/http";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { HttpModule, registeredRoutes } from "@efkit/http";
import { messagingDeclarations } from "@efkit/messaging";
import { ConfigProvider, Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AppModule } from "../src/app.js";
import { http } from "../src/config/http.js";
import { GetGreetingHandler } from "../src/modules/greeting/presentation/handlers/get-greeting.handlers.js";
import { GreetingEventsHandler } from "../src/modules/greeting/presentation/handlers/greeting-events.handlers.js";
import { PostGreetingHandler } from "../src/modules/greeting/presentation/handlers/post-greeting.handlers.js";
import { ExportPeople } from "../src/modules/people/presentation/handlers/export-people.handlers.js";
import { ImportPeople } from "../src/modules/people/presentation/handlers/import-people.handlers.js";
import { EchoHandler } from "../src/modules/socket/presentation/handlers/echo.handlers.js";

const read = (env: Record<string, unknown>) =>
  Effect.runPromise(http.parse(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true })));

describe("uWS listener settings", () => {
  it("defaults to loopback and port 3000", async () => {
    await expect(read({})).resolves.toEqual({ host: "127.0.0.1", port: 3000 });
  });

  it("reads HOST and PORT, including an ephemeral port 0", async () => {
    await expect(read({ HOST: "0.0.0.0", PORT: "8080" })).resolves.toEqual({
      host: "0.0.0.0",
      port: 8080,
    });
    await expect(read({ PORT: "0" })).resolves.toMatchObject({ port: 0 });
    await expect(read({ PORT: "65535" })).resolves.toMatchObject({ port: 65535 });
  });

  it("keeps a present but empty HOST instead of defaulting it", async () => {
    await expect(read({ HOST: "" })).resolves.toEqual({ host: "", port: 3000 });
  });

  it.each(["", "abc", "-1", "70000", "3000.5"])("rejects a malformed PORT=%j", async (PORT) => {
    await expect(read({ PORT })).rejects.toThrow(/PORT/);
  });

  it("declares the same routes and channels as before the listener moved to the host", () => {
    const reader = metadata.fork();
    const graph = inspectModuleGraph(AppModule, reader, [], { deferInjected: true });
    const routes = registeredRoutes(
      graph.uses.filter((use): use is HttpUse => use.module === HttpModule && !use.deferred),
      reader,
    );
    const socket = graph.modules.find((module) => module.name === "SocketModule");

    expect(routes.map(({ method, path, handler }) => [method, path, handler])).toEqual([
      ["GET", "/greeting/", GetGreetingHandler],
      ["POST", "/greeting/", PostGreetingHandler],
      ["GET", "/greeting/events", GreetingEventsHandler],
      ["POST", "/people/import", ImportPeople],
      ["GET", "/people/export", ExportPeople],
    ]);
    expect(socket && reader.get(messagingDeclarations, socket)).toEqual([
      { handlers: [EchoHandler], channels: ["/ws-short"] },
      { handlers: [EchoHandler], channels: ["/ws"] },
    ]);
  });
});
