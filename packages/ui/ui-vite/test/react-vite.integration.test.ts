import type { ChildProcess } from "node:child_process";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

// Runs `vite` and `vite build` over examples/example-ui-react, so it needs the workspace built
// first: the plugin runs from its `dist`, and the example imports the built packages.
const example = fileURLToPath(new URL("../../../../examples/example-ui-react/", import.meta.url));
const vite = join(
  dirname(createRequire(import.meta.url).resolve("vite/package.json")),
  "bin/vite.js",
);
const run = promisify(execFile);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

async function until<T>(read: () => Promise<T | undefined>, seconds = 60): Promise<T> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** The entry script of the example, in bytes, with room for React, react-dom, Effect's core, the router and the reader of live streams. */
const SIZE_CAP = 480_000;

const children: ChildProcess[] = [];
const start = (command: string, args: string[], env: Record<string, string> = {}) => {
  const child = spawn(command, args, { cwd: example, env: { ...process.env, ...env } });
  children.push(child);
  return child;
};
const text = (base: string, path: string, init?: RequestInit) =>
  fetch(base + path, init).then(async (response) => ({
    status: response.status,
    type: response.headers.get("content-type") ?? "",
    body: await response.text(),
  }));
/** The id the compile step gives the n-th server function of a component. */
const hash = (path: string, name: string) =>
  createHash("sha256").update(`${path}#${name}`).digest("hex").slice(0, 8);
/**
 * Posts the counter's `Bump` as the browser's request does: the encoded action as a devalue
 * argument, to the platform's route, the page in a header. The component's one `useDispatcher` is
 * server function 0.
 */
const bump = (base: string, delta: number) =>
  text(
    base,
    `/_$_efkit_ui_$_/actions/${hash("/src/modules/counter/components/counter.tsx", "__efkitInline0")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-efkit-page": "/counter" },
      body: `[[1],{"_tag":2,"delta":3},"counter.bump",${delta}]`,
    },
  );
/**
 * Posts the footer's `Visits` the same way and reads the first line of the answer: the handler
 * returns a `Stream`, so the server answers NDJSON and not one value, and the read stops it.
 */
const followVisits = async (base: string) => {
  const response = await fetch(
    `${base}/_$_efkit_ui_$_/actions/${hash("/src/modules/site/components/visitors.tsx", "__efkitInline0")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-efkit-page": "/" },
      body: '[[1],{"_tag":2},"site.visits"]',
    },
  );
  const reader = response.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  return { status: response.status, type: response.headers.get("content-type") ?? "", first };
};
const routesCli = join(example, "../../packages/ui/ui-vite/dist/routes-cli.js");
const routesFile = join(example, "src/routes.gen.ts");
const routesBefore = readFileSync(routesFile, "utf8");
const visits = (html: string) => Number(/Visit #(\d+)/.exec(html)?.[1]);

afterAll(async () => {
  for (const child of children) {
    child.kill("SIGINT");
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  rmSync(join(example, "src/restart-probe.ts"), { force: true });
  // The file that registers the routes is what the pages declare: put it back as it was.
  writeFileSync(routesFile, routesBefore);
});

describe("@efkit/vite on the React UI example", () => {
  it("builds the browser and the server, and the built application serves both", async () => {
    // A build of its own, as `vite build` runs outside a test runner: React's development build would double the entry.
    await run(process.execPath, [vite, "build"], {
      cwd: example,
      env: { ...process.env, NODE_ENV: "production" },
    });
    await run(process.execPath, [routesCli, "--check"], { cwd: example });
    const manifest = JSON.parse(
      readFileSync(join(example, "dist/client/.vite/manifest.json"), "utf8"),
    ) as Record<string, { file: string; css?: string[]; isEntry?: boolean }>;
    const entry = Object.values(manifest).find((chunk) => chunk.isEntry)!;
    expect(existsSync(join(example, "dist/server/main.js"))).toBe(true);
    const styles = entry
      .css!.map((file) => readFileSync(join(example, "dist/client", file), "utf8"))
      .join("\n");
    expect(styles).toContain(".shell");
    expect(styles).toMatch(/\.rounded-md/);

    const port = await freePort();
    start(process.execPath, ["dist/server/main.js"], { PORT: String(port) });
    const base = `http://127.0.0.1:${port}`;
    const page = await until(async () => {
      const response = await text(base, "/counter");
      return response.status === 200 ? response : undefined;
    });
    // Efkit writes the document's frame: after the head the layout wrote, the stylesheet and the
    // entry script, then the payload; React rendered the rest and hydrates it.
    const head = page.body.slice(0, page.body.indexOf("</head>"));
    expect(head).toContain("<title>Efkit UI</title>");
    expect(head).toContain(`rel="stylesheet" href="/${entry.css![0]}"`);
    expect(head).toContain(
      `<script type="module" src="/${entry.file}"></script><script id="__efkit_ui__"`,
    );
    expect(page.body).toContain('<div id="root"><div class="shell">');
    const script = await text(base, `/${entry.file}`);
    expect(script.status).toBe(200);
    expect(script.type).toContain("javascript");
    expect((await text(base, "/missing")).status).toBe(404);
    // The browser reads the pages' module graph and serves nothing: the server's wiring, the
    // action dispatcher and the handlers and services only the server runs stay out.
    for (const server of [
      "HttpRouter",
      "UseHttp",
      "OnHttpError",
      "jmespath",
      "EventBus",
      "dispatchEffect",
      "UiServer",
      "DispatcherModule",
      "UseDispatcher",
      "BumpAction",
      "CounterService",
      "FindUserAction",
      "UsersService",
      "VisitorsService",
      "DashboardService",
      "No user ",
      "Lovelace",
      "process.uptime",
    ]) {
      expect(script.body, server).not.toContain(server);
    }
    // The browser does call the action, by its tag, through the request `useDispatcher` compiles to.
    expect(script.body).toContain("counter.bump");
    expect(script.body).toContain("site.visits");
    expect(script.body.length).toBeLessThan(SIZE_CAP);
    // The server function the browser calls runs the dispatcher: the count is 100, then 101, and doubled.
    const called = await bump(base, 1);
    expect(called.status).toBe(200);
    expect(called.type).toContain("text/plain");
    expect(called.body).toBe("[101]");
    expect((await bump(base, 101)).body).toBe("[202]");
    // The footer's action answers each element of the stream as a line of devalue.
    const followed = await followVisits(base);
    expect(followed.status).toBe(200);
    expect(followed.type).toBe("application/x-ndjson");
    expect(followed.first).toMatch(/^\[\d+\]\n$/);
  }, 180_000);

  it("serves the browser through Vite and the application through the proxy, and restarts on a change", async () => {
    const port = await freePort();
    start(process.execPath, [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"]);
    const base = `http://127.0.0.1:${port}`;
    const page = await until(async () => {
      const response = await text(base, "/");
      return response.status === 200 ? response : undefined;
    });
    expect(page.body).toContain('type="module" src="/@vite/client"');
    expect(page.body).toContain('type="module" src="/@id/virtual:efkit/client"');
    expect(page.body).toContain('rel="stylesheet" href="/src/assets/styles.css"');

    const client = await text(base, "/@id/virtual:efkit/client");
    expect(client.type).toContain("javascript");
    // The Fast Refresh runtime is imported before the first component module, as an `index.html` would carry it.
    expect(client.body).toMatch(/@vitejs\/plugin-react\/preamble[\s\S]+import "\/src\/client\.ts"/);
    expect((await text(base, "/src/client.ts")).body).toContain("ReactBrowser.mount(AppModule)");
    const preamble = await text(base, "/@id/__x00__@vitejs/plugin-react/preamble");
    expect(preamble.status).toBe(200);
    expect(preamble.body).toContain("injectIntoGlobalHook(window)");
    const handler = await text(base, "/src/modules/counter/actions/bump.handler.actions.ts");
    expect(handler.status).toBe(200);
    // The browser's copy of an action handler keeps the class and drops what `handle()` read.
    expect(handler.body).toContain("BumpAction");
    expect(handler.body).not.toContain("CounterService");

    expect((await bump(base, 1)).body).toBe("[101]");
    // The component's browser copy requests the server function and holds nothing of the dispatcher.
    const component = await text(base, "/src/modules/counter/components/counter.tsx");
    expect(component.status).toBe(200);
    expect(component.body).toContain("__efkitRpc(");
    expect(component.body).not.toContain("dispatchEffect");
    expect(component.body).not.toContain("serviceKey");

    const before = visits((await text(base, "/")).body);
    expect(before).toBeGreaterThan(1);
    writeFileSync(join(example, "src/restart-probe.ts"), "export const probe = 1;\n");
    await until(async () => {
      const response = await text(base, "/");
      return visits(response.body) === 1 ? response : undefined;
    });
  }, 180_000);
});
