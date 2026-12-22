import type { DIContainer, OperationScope } from "@efkit/core/contracts";
import { createHttpClient } from "@efkit/ui/http";
import { createOidcClient } from "@efkit/ui/oidc-client";
import { createSseClient, type SseClient } from "@efkit/ui/sse";
import { createWsClient } from "@efkit/ui/ws";
import { Context, Effect, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";
import { createClientEnvironment } from "../src/client/client-environment.js";
import { PageEnvironment } from "../src/services/page-environment.js";

class Greeting extends Context.Service<Greeting, string>()("test/EnvironmentGreeting") {}
class Missing extends Context.Service<Missing, string>()("test/EnvironmentMissing") {}

const operations = { run: <A, E, R>(effect: Effect.Effect<A, E, R>) => effect } as OperationScope;

describe("Environment.resolve", () => {
  it("resolves a service synchronously from the browser's built Layer", async () => {
    const environment = await createClientEnvironment(Layer.succeed(Greeting, "hello"));
    try {
      expect(environment.resolve(Greeting)).toBe("hello");
      expect(environment.resolve(Missing)).toBeUndefined();
    } finally {
      await environment.dispose();
    }
  });

  it("automatically resolves declared HTTP, WebSocket and SSE clients in browser work", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const webSocket = vi.fn(() => {
      throw new Error("The connection must stay lazy");
    });
    const Http = createHttpClient({ baseUrl: "https://api.example.com", fetch });
    const Products = createWsClient({ url: "ws://test/products", webSocket });
    const Chat = createWsClient({ url: "ws://test/chat", webSocket });
    const Events = createSseClient({ url: "/events" });
    expect(fetch).not.toHaveBeenCalled();
    expect(webSocket).not.toHaveBeenCalled();
    const environment = await createClientEnvironment(Layer.empty);
    try {
      const clients = await environment.run(function* () {
        return [yield* Http, yield* Products, yield* Chat, yield* Events];
      });
      expect(clients).toEqual([
        environment.resolve(Http),
        environment.resolve(Products),
        environment.resolve(Chat),
        environment.resolve(Events),
      ]);
      expect(clients[1]).not.toBe(clients[2]);
      expect(environment.resolve(Products.store)?.get().status).toBe("idle");
      expect(environment.resolve(Events.store)?.get()).toBe("idle");
      expect(fetch).not.toHaveBeenCalled();
      expect(webSocket).not.toHaveBeenCalled();
    } finally {
      await environment.dispose();
    }
  });

  it("snapshots declarations at startup and keeps client instances scoped to each environment", async () => {
    const Early = createSseClient({ url: "/early" });
    const first = await createClientEnvironment(Layer.empty);
    const Late = createSseClient({ url: "/late" });
    const second = await createClientEnvironment(Layer.empty);
    try {
      expect(first.resolve(Late)).toBeUndefined();
      expect(second.resolve(Late)?.status).toBe("idle");
      const early = first.resolve(Early);
      expect(early).toBeDefined();
      expect(second.resolve(Early)).not.toBe(early);
      await first.dispose();
      expect(early?.status).toBe("closed");
      expect(second.resolve(Early)?.status).toBe("idle");
    } finally {
      await first.dispose();
      await second.dispose();
    }
  });

  it("automatically provides separate auth services and disposes them with the environment", async () => {
    const Account = createOidcClient({ clientId: "account" });
    const Admin = createOidcClient({ clientId: "admin" });
    const environment = await createClientEnvironment();
    try {
      const [account, admin] = await environment.run(function* () {
        return [yield* Account, yield* Admin] as const;
      });
      expect(environment.resolve(Account)).toBe(account);
      expect(environment.resolve(Admin)).toBe(admin);
      expect(account).not.toBe(admin);

      const accountStore = environment.resolve(Account.store);
      const adminStore = environment.resolve(Admin.store);
      expect(accountStore?.get().status).toBe("loading");
      expect(adminStore?.get().status).toBe("loading");
      expect(accountStore).not.toBe(adminStore);

      await environment.dispose();
      await expect(account.start().promise()).rejects.toMatchObject({ code: "disposed" });
    } finally {
      await environment.dispose();
    }
  });

  it("lets an explicit layer override an automatically registered client", async () => {
    const Events = createSseClient({ url: "/events" });
    const replacement = {
      status: "closed",
      connect: vi.fn(),
      close: vi.fn(),
      on: vi.fn(() => vi.fn()),
    } satisfies SseClient;
    const environment = await createClientEnvironment(Layer.succeed(Events, replacement));
    try {
      expect(environment.resolve(Events)).toBe(replacement);
      expect(
        await environment.run(function* () {
          return yield* Events;
        }),
      ).toBe(replacement);
    } finally {
      await environment.dispose();
    }
  });

  it("shares explicitly provided client layers and closes their connections with the environment", async () => {
    const sources: { readonly close: () => void }[] = [];
    class Source extends EventTarget {
      readonly close = vi.fn();
      constructor() {
        super();
        sources.push(this);
      }
    }
    vi.stubGlobal("EventSource", Source);
    const Events = createSseClient({ url: "/events" });
    const environment = await createClientEnvironment(Events.layer);
    try {
      const client = environment.resolve(Events)!;
      expect(
        await environment.run(function* () {
          return yield* Events;
        }),
      ).toBe(client);
      client.connect();
      client.connect();
      expect(sources).toHaveLength(1);
      await environment.dispose();
      expect(sources[0]?.close).toHaveBeenCalledOnce();
      expect(() => client.connect()).toThrow("disposed SseService");
    } finally {
      await environment.dispose();
      vi.unstubAllGlobals();
    }
  });

  it("resolves a service from the server's projected Effect context", () => {
    const Events = createSseClient({ url: "/server-must-not-connect" });
    const context = Context.make(Greeting, "server") as Context.Context<never>;
    const container = { resolve: () => Effect.die("unused") } as unknown as DIContainer;
    const environment = PageEnvironment.server({ context, container }, operations, "test");
    expect(environment.resolve(Greeting)).toBe("server");
    expect(environment.resolve(Missing)).toBeUndefined();
    expect(environment.resolve(Events)).toBeUndefined();
  });

  it("resolves a committed module provider through the server container when it is not projected", () => {
    const container = {
      resolve: (token: unknown) =>
        token === Greeting ? Effect.succeed("container") : Effect.fail("missing"),
    } as unknown as DIContainer;
    const environment = PageEnvironment.server(
      { context: Context.empty(), container },
      operations,
      "test",
    );
    expect(environment.resolve(Greeting)).toBe("container");
    expect(environment.resolve(Missing)).toBeUndefined();
  });
});
