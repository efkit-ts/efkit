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

// Runs `vite` and `vite build` over examples/example-ui, so it needs the workspace built first:
// the plugin runs from its `dist`, and the example imports the built packages.
const example = fileURLToPath(new URL("../../../../examples/example-ui/", import.meta.url));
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
/** Posts the counter's `bump(1)` as the browser's stub does: devalue arguments, the page in a header. */
const bump = (base: string) =>
  text(base, `/_$_efkit_ui_$_/actions/bada23f8`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-efkit-page": "/counter" },
    body: "[[1],1]",
  });
/** Posts the inline `"use server"` function of the counter component, which doubles the count. */
const hash = (path: string, name: string) =>
  createHash("sha256").update(`${path}#${name}`).digest("hex").slice(0, 8);
const double = (base: string) =>
  text(
    base,
    `/_$_efkit_ui_$_/actions/${hash("/src/modules/counter/components/counter.tsrx", "__efkitInline0")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-efkit-page": "/counter" },
      body: "[[],1]",
    },
  );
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
  rmSync(join(example, "src/modules/counter/pages/added.pages.ts"), { force: true });
  // The page this test added is registered in the file `vite` writes: put it back as it was.
  writeFileSync(routesFile, routesBefore);
});

describe("@efkit/vite on the UI example", () => {
  it("builds the browser and the server, and the built application serves both", async () => {
    await run(process.execPath, [vite, "build"], { cwd: example });
    // The file that registers the routes is what the pages declare, as `efkit-routes --check` says.
    await run(process.execPath, [routesCli, "--check"], { cwd: example });
    const manifest = JSON.parse(
      readFileSync(join(example, "dist/client/.vite/manifest.json"), "utf8"),
    ) as Record<string, { file: string; css?: string[]; isEntry?: boolean }>;
    const entry = Object.values(manifest).find((chunk) => chunk.isEntry)!;
    expect(existsSync(join(example, "dist/server/main.js"))).toBe(true);
    const styles = entry
      .css!.map((file) => readFileSync(join(example, "dist/client", file), "utf8"))
      .join("\n");
    const themeRule = /\.theme-note\.tsrx-[0-9a-f]+\{([^}]+)\}/.exec(styles);
    expect(themeRule?.[1]).toContain("border-left-width:4px");
    expect(themeRule?.[1]).not.toContain("@apply");

    const port = await freePort();
    start(process.execPath, ["dist/server/main.js"], { PORT: String(port) });
    const base = `http://127.0.0.1:${port}`;
    const page = await until(async () => {
      const response = await text(base, "/counter");
      return response.status === 200 ? response : undefined;
    });
    expect(page.body).toContain(`<script type="module" src="/${entry.file}">`);
    expect(page.body).toContain(`<link rel="stylesheet" href="/${entry.css![0]}">`);
    const script = await text(base, `/${entry.file}`);
    expect(script.status).toBe(200);
    expect(script.type).toContain("javascript");
    expect((await text(base, "/missing")).status).toBe(404);
    // The browser reads the pages' module graph and serves nothing: the server's wiring stays out.
    for (const server of ["HttpRouter", "UseHttp", "OnHttpError", "jmespath", "EventBus"]) {
      expect(script.body, server).not.toContain(server);
    }
    // Effect's core, Schema, `Route`, `Stream` and `SubscriptionRef` for the live counter, and the router's payload validators and prefetch: about 272 kB.
    expect(script.body.length).toBeLessThan(276_000);
    // The build registered the action module with the runtime: the host names no functions.
    const called = await bump(base);
    expect(called.status).toBe(200);
    expect(called.body).toContain("101");
    // The count is 101 and the inline function, which only the server holds, doubles it.
    expect((await double(base)).body).toContain("202");
  }, 180_000);

  it("serves the browser through Vite and the application through the proxy, and restarts on a change", async () => {
    const port = await freePort();
    start(process.execPath, [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"]);
    const base = `http://127.0.0.1:${port}`;
    const page = await until(async () => {
      const response = await text(base, "/");
      return response.status === 200 ? response : undefined;
    });
    expect(page.body).toContain('<script type="module" src="/@vite/client">');
    expect(page.body).toContain('<link rel="stylesheet" href="/src/assets/styles.css">');

    const client = await text(base, "/@id/virtual:efkit/client");
    expect(client.type).toContain("javascript");
    expect(client.body).toContain("BrowserRuntime.runMain(RippleBrowser.mount(AppModule)");
    const stub = await text(base, "/src/modules/counter/actions/bump.actions.ts");
    expect(stub.body).toContain("rpc(");
    expect(stub.body).not.toContain("serviceKey");

    expect((await bump(base)).body).toContain("101");
    expect((await double(base)).body).toContain("202");
    const inline = await text(base, "/src/modules/counter/components/counter.tsrx?import");
    expect(inline.body).toContain("tryPromise");
    expect(inline.body).not.toContain("CounterService");

    // A page file added while `vite` serves is found by the app's glob: no list names it.
    expect((await text(base, "/added")).status).toBe(404);
    writeFileSync(
      join(example, "src/modules/counter/pages/added.pages.ts"),
      `import { Page } from "@efkit/ui-platform";
import { Counter } from "../components/counter.tsrx";
import { CounterModule } from "../counter.module.js";
import { UseModule } from "@efkit/core";

@Page(Counter, "/added")
@UseModule(CounterModule)
export class AddedPage {}
`,
    );
    const added = await until(async () => {
      const response = await text(base, "/added");
      return response.status === 200 ? response : undefined;
    });
    expect(added.body).toContain("Server counter");

    const before = visits((await text(base, "/")).body);
    expect(before).toBeGreaterThan(1);
    writeFileSync(join(example, "src/restart-probe.ts"), "export const probe = 1;\n");
    await until(async () => {
      const response = await text(base, "/");
      return visits(response.body) === 1 ? response : undefined;
    });
  }, 180_000);
});
