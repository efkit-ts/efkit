import type { IncomingMessage, ServerResponse } from "node:http";
import type { ViteDevServer } from "vite";
import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedEfkitOptions } from "../src/types/efkit-options.js";

interface FakeWorker {
  readonly port: number;
  readonly ready: Promise<void>;
  readonly stop: ReturnType<typeof vi.fn>;
  start(): void;
  crash(): void;
}

const workers: FakeWorker[] = [];
const proxied: number[] = [];

vi.mock("../src/lib/start-worker.js", () => ({
  startWorker: async () => {
    let start!: () => void;
    let crash!: () => void;
    const ready = new Promise<void>((resolve, reject) => {
      start = resolve;
      crash = () => reject(new Error("The Efkit application did not listen"));
    });
    ready.catch(() => undefined);
    const worker = {
      port: 4000 + workers.length,
      ready,
      stop: vi.fn(async () => {}),
      start,
      crash,
    };
    workers.push(worker);
    return worker;
  },
}));
vi.mock("../src/lib/proxy-request.js", () => ({
  proxyRequest: (port: number, _incoming: IncomingMessage, outgoing: ServerResponse) => {
    proxied.push(port);
    outgoing.end();
  },
}));

const { efkitDev } = await import("../src/plugins/efkit-dev.js");

const root = "/app";
const tick = () => new Promise((resolve) => setTimeout(resolve, 60));

function devServer() {
  const watcher = new EventEmitter();
  const sent: Array<{ type: string }> = [];
  let middleware!: (incoming: IncomingMessage, outgoing: ServerResponse) => Promise<void>;
  const server = {
    config: {
      root,
      configFile: `${root}/vite.config.ts`,
      base: "/",
      logger: { info: vi.fn(), error: vi.fn() },
    },
    watcher,
    ws: { send: (payload: { type: string }) => sent.push(payload) },
    environments: { client: { moduleGraph: { getModulesByFile: () => undefined } } },
    middlewares: { use: (handler: typeof middleware) => (middleware = handler) },
  } as unknown as ViteDevServer;
  const plugin = efkitDev({
    main: "/src/main.ts",
    renderer: { extension: "tsrx" },
  } as ResolvedEfkitOptions);
  const post = (plugin.configureServer as (server: ViteDevServer) => () => void)(server);
  post();
  const request = async (accept = "text/html") => {
    const outgoing = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      body: "",
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      end(body = "") {
        this.body = body;
      },
    };
    await middleware(
      { headers: { accept } } as IncomingMessage,
      outgoing as unknown as ServerResponse,
    );
    return outgoing;
  };
  return { save: (file: string) => watcher.emit("change", `${root}/${file}`), sent, request };
}

beforeEach(() => {
  workers.length = 0;
  proxied.length = 0;
});

describe("efkitDev restarts", () => {
  it("restarts again after a start fails, and reloads the page that saw the failure", async () => {
    const dev = devServer();
    await tick();
    workers[0]!.start();

    dev.save("src/broken.ts");
    await tick();
    workers[1]!.crash();
    await tick();
    expect(dev.sent.at(-1)?.type).toBe("error");
    const page = await dev.request();
    expect(page.statusCode).toBe(502);
    expect(page.body).toContain("/@vite/client");
    expect((await dev.request("application/json")).body).toBe(
      "The Efkit application did not listen",
    );

    dev.save("src/broken.ts");
    await tick();
    expect(workers).toHaveLength(3);
    workers[2]!.start();
    await tick();
    expect(dev.sent.at(-1)?.type).toBe("full-reload");
    await dev.request();
    expect(proxied).toEqual([4002]);
  });

  it("folds a burst of saves into one restart and restarts a start a later save made stale", async () => {
    const dev = devServer();
    await tick();
    workers[0]!.start();

    dev.save("src/a.ts");
    dev.save("src/b.ts");
    await tick();
    expect(workers).toHaveLength(2);

    dev.save("src/c.ts");
    await tick();
    expect(workers[1]!.stop).toHaveBeenCalled();
    expect(workers).toHaveLength(3);
    workers[2]!.start();
    await tick();
    await dev.request();
    expect(proxied).toEqual([4002]);
  });
});
