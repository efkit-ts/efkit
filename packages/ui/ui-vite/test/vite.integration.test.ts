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

// Runs `vite` and `vite build` over examples/example-ui-ripple, so it needs the workspace built first:
// the plugin runs from its `dist`, and the example imports the built packages.
const example = fileURLToPath(new URL("../../../../examples/example-ui-ripple/", import.meta.url));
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

/**
 * The entry script of the example, in bytes, with room for Effect's core, the router, live streams
 * and `@efkit/ui` form/auth code.
 */
const SIZE_CAP = 315_000;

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
/** The id Ripple's runtime gives the n-th server function the plugin compiled in a component. */
const hash = (path: string, name: string) =>
  createHash("sha256").update(`${path}#${name}`).digest("hex").slice(0, 8);
/**
 * Posts the counter's `Bump` as the browser's stub does: the encoded action as a devalue argument,
 * to the platform's route, the page in a header. The component's one `useDispatcher` is server function 0.
 */
const bump = (base: string, delta: number) =>
  text(
    base,
    `/_$_efkit_ui_$_/actions/${hash("/src/modules/counter/components/counter.tsrx", "__efkitInline0")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-efkit-page": "/counter" },
      body: `[[1],{"_tag":2,"delta":3},"counter.bump",${delta}]`,
    },
  );
/**
 * Posts the footer's `Visits` the same way and reads the first frame of the answer: the handler
 * returns a `Stream`, so the server answers a stream of frames and not one JSON body, and the
 * read stops it. The footer's one `useDispatcher` is server function 0.
 */
const followVisits = async (base: string) => {
  const response = await fetch(
    `${base}/_$_efkit_ui_$_/actions/${hash("/src/modules/site/components/visitors.tsrx", "__efkitInline0")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-efkit-page": "/" },
      body: `[[1],{"_tag":2},"site.visits"]`,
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
const visitorsFile = join(example, "src/modules/site/components/visitors.tsrx");
const visitorsBefore = readFileSync(visitorsFile, "utf8");
const visits = (html: string) => Number(/Visit #(\d+)/.exec(html)?.[1]);
const serviceFile = join(example, "src/modules/counter/services/counter.service.ts");
const serviceBefore = readFileSync(serviceFile, "utf8");

afterAll(async () => {
  for (const child of children) {
    child.kill("SIGINT");
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  rmSync(join(example, "src/restart-probe.ts"), { force: true });
  rmSync(join(example, "src/modules/counter/pages/added.pages.ts"), { force: true });
  // The page this test added is registered in the file `vite` writes: put it back as it was.
  writeFileSync(routesFile, routesBefore);
  writeFileSync(visitorsFile, visitorsBefore);
  writeFileSync(serviceFile, serviceBefore);
});

describe("@efkit/vite on the UI example", () => {
  it("builds the browser and the server, and the built application serves both", async () => {
    await run("node", [vite, "build"], { cwd: example });
    // The file that registers the routes is what the pages declare, as `efkit-routes --check` says.
    await run("node", [routesCli, "--check"], { cwd: example });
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
    // The browser reads the pages' module graph and serves nothing: the server's wiring, the
    // action dispatcher and the handlers and services only the server runs stay out. A class name
    // is minified, so a message only a handler's `handle()` holds stands for its body.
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
      // What the modules list with `@UseLayer` holds: the example's users and the process uptime.
      "Lovelace",
      "process.uptime",
    ]) {
      expect(script.body, server).not.toContain(server);
    }
    // The browser does call the action, by its tag, through the request `useDispatcher` compiles to.
    expect(script.body).toContain("counter.bump");
    expect(script.body).toContain("site.visits");
    // Effect's core, Schema and `Route`, and the router's payload validators and prefetch.
    expect(script.body.length).toBeLessThan(SIZE_CAP);
    // The server function the browser calls runs the dispatcher: the count is 100, then 101, and doubled.
    const called = await bump(base, 1);
    expect(called.status).toBe(200);
    expect(called.body).toContain("101");
    expect((await bump(base, 101)).body).toContain("202");
    // The footer's action answers a stream of frames, the first being the count the server has.
    const followed = await followVisits(base);
    expect(followed.status).toBe(200);
    expect(followed.type).toContain("application/x-ripple-stream");
    expect(followed.first).toMatch(/^\[1,0,"v","\[\d+\]"\]\n$/);
  }, 180_000);

  it("serves the browser through Vite and the application through the proxy, replaces a component in place and restarts on a change", async () => {
    const port = await freePort();
    start("node", [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"]);
    const base = `http://127.0.0.1:${port}`;
    const page = await until(async () => {
      const response = await text(base, "/");
      return response.status === 200 ? response : undefined;
    });
    expect(page.body).toContain('<script type="module" src="/@vite/client">');
    expect(page.body).toContain('<script type="module" src="/@id/virtual:efkit/client">');
    expect(page.body).toContain('<link rel="stylesheet" href="/src/assets/styles.css">');

    const client = await text(base, "/@id/virtual:efkit/client");
    expect(client.type).toContain("javascript");
    expect(client.body).toContain('import "/src/client.ts"');
    expect((await text(base, "/src/client.ts")).body).toContain("RippleBrowser.mount(AppModule)");
    const handler = await text(base, "/src/modules/counter/actions/bump.handler.actions.ts");
    expect(handler.status).toBe(200);
    // The browser's copy of an action handler keeps the class and drops what `handle()` read.
    expect(handler.body).toContain("BumpAction");
    expect(handler.body).not.toContain("CounterService");

    expect((await bump(base, 1)).body).toContain("101");
    // The component's browser copy requests the server function and holds nothing of the dispatcher.
    const component = await text(base, "/src/modules/counter/components/counter.tsrx?import");
    expect(component.body).toContain("__efkitRpc(");
    expect(component.body).not.toContain("dispatchEffect");
    expect(component.body).not.toContain("serviceKey");

    // A page file added while `vite` serves is found by the counter module's glob, under its /counter prefix: no list names it.
    expect((await text(base, "/counter/added")).status).toBe(404);
    const addPage = () =>
      writeFileSync(
        join(example, "src/modules/counter/pages/added.pages.ts"),
        `import { Page } from "@efkit/ui-platform";
import { Counter } from "../components/counter.tsrx";

@Page(Counter, "/added")
export class AddedPage {}
`,
      );
    addPage();
    // A file written while the watcher still scans its initial tree is seen as initial, with no
    // `add` event: write it again, spaced beyond a restart, until the application serves it.
    let written = Date.now();
    const added = await until(async () => {
      const response = await text(base, "/counter/added");
      if (response.status === 200) {
        return response;
      }
      if (Date.now() - written > 10_000) {
        addPage();
        written = Date.now();
      }
      return undefined;
    });
    expect(added.body).toContain("Server counter");

    const before = visits((await text(base, "/")).body);
    expect(before).toBeGreaterThan(1);
    // A component is replaced in the running application: the page renders the edit and the
    // count the application kept goes on.
    writeFileSync(
      visitorsFile,
      visitorsBefore.replace("since the server started", "since the server started, edited"),
    );
    const edited = await until(async () => {
      const response = await text(base, "/");
      return response.body.includes("edited") ? response : undefined;
    });
    expect(visits(edited.body)).toBeGreaterThan(before);
    writeFileSync(visitorsFile, visitorsBefore);

    writeFileSync(join(example, "src/restart-probe.ts"), "export const probe = 1;\n");
    await until(async () => {
      const response = await text(base, "/");
      return visits(response.body) === 1 ? response : undefined;
    });

    // A module that does not transform fails the start: the page names the failure, and the next
    // save that fixes it starts the application again.
    writeFileSync(serviceFile, `${serviceBefore}\nconst broken = ;\n`);
    const failed = await until(async () => {
      const response = await text(base, "/", { headers: { accept: "text/html" } });
      return response.status === 502 && response.body.includes("counter.service.ts")
        ? response
        : undefined;
    });
    expect(failed.body).not.toContain("did not serve on port");
    writeFileSync(serviceFile, serviceBefore);
    await until(async () => {
      const response = await text(base, "/");
      return response.status === 200 ? response : undefined;
    });
  }, 180_000);
});
