import type { ServerResponse } from "node:http";
import type { DevEnvironment, Plugin, ViteDevServer } from "vite";
import { sep } from "node:path";
import type { Worker } from "../lib/start-worker.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { proxyRequest } from "../lib/proxy-request.js";
import { proxyUpgrade } from "../lib/proxy-upgrade.js";
import { startWorker } from "../lib/start-worker.js";

/**
 * Development: Vite serves the browser's modules, assets and hot updates; every other request
 * goes to the Efkit application, which runs `main` in a child process that loads its modules
 * through the server environment. A change that environment's hot updates cannot apply, such as
 * one to a module, a service or `main`, restarts that process, and the browser reloads once the
 * page it would see is the new one; a component is replaced in the running application.
 */
const SETTLE_MS = 30;

/** The files whose service-key injection the compiler derives from the whole project's types. */
const analyzed = /\.[cm]?tsx?$/;

/**
 * The compiler analyzes the project's types again after a change, which can change the injection
 * of a file that did not change: the next run transforms every analyzed source of the project anew.
 */
function invalidateAnalyzed(environment: DevEnvironment, root: string) {
  for (const module of environment.moduleGraph.idToModuleMap.values()) {
    const file = module.file;
    if (
      file?.startsWith(root) &&
      analyzed.test(file) &&
      !file.includes(`${sep}node_modules${sep}`) &&
      !/\.d\.[cm]?ts$/.test(file)
    ) {
      environment.moduleGraph.invalidateModule(module);
    }
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(worker: Promise<Worker>) {
  const started = await worker;
  await started.ready;
  return started;
}

/**
 * Answers while the application cannot: a page gets Vite's client, so the reload that follows the
 * next successful start replaces it.
 */
function unavailable(
  accept: string | undefined,
  base: string,
  error: unknown,
  outgoing: ServerResponse,
) {
  const message = error instanceof Error ? error.message : String(error);
  outgoing.statusCode = 502;
  if (!accept?.includes("text/html")) {
    outgoing.setHeader("content-type", "text/plain; charset=utf-8");
    outgoing.end(message);
    return;
  }
  const escaped = message.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
  outgoing.setHeader("content-type", "text/html; charset=utf-8");
  outgoing.end(
    `<!doctype html><meta charset="utf-8"><title>Efkit application unavailable</title>` +
      `<script type="module" src="${base}@vite/client"></script>` +
      `<pre>${escaped}\n\nIts output is in the terminal; this page reloads once it starts.</pre>`,
  );
}

export function efkitDev(options: ResolvedEfkitOptions): Plugin {
  const serverSources = new RegExp(
    String.raw`\.(?:[cm]?[jt]sx?|${options.renderer.extension}|json)$`,
  );
  return {
    name: "efkit:dev",
    apply: "serve",
    configureServer(server: ViteDevServer) {
      if (process.env.EFKIT_VITE_WORKER) {
        return;
      }
      const { root } = server.config;
      const logger = server.config.logger;
      const environment = server.environments.ssr;
      const inBrowser = (file: string) =>
        Boolean(server.environments.client.moduleGraph.getModulesByFile(file)?.size);
      const boot = () =>
        startWorker({
          main: options.main,
          environment,
          reload: (file) =>
            file ? restart(file, !inBrowser(file)) : restart("a full reload", true),
        });
      let current: Promise<Worker> = boot();
      // The last start failed: the page that saw its error reloads once a start succeeds.
      let failed = false;
      const first = current;
      void ready(first).then(undefined, (error: unknown) => current === first && fail(error));

      // Changes that arrive during a restart join one queued run rather than being dropped, so a
      // worker never keeps code older than the last save.
      let restarting: Promise<void> | undefined;
      let queued: { file: string; reload: boolean; analyzed: boolean } | undefined;
      let superseded: (() => void) | undefined;

      const fail = (error: unknown) => {
        failed = true;
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`efkit: the application did not start: ${message}; save a file to retry`, {
          timestamp: true,
        });
        server.ws.send({
          type: "error",
          err: {
            message: `${message}. Its output is in the terminal; save a file to retry.`,
            stack: "",
          },
        });
      };
      const take = () => {
        const next = queued;
        queued = undefined;
        return next;
      };
      const run = async () => {
        try {
          while (queued) {
            // One editor save is often several events: let them land in one restart.
            await delay(SETTLE_MS);
            const { file, reload: requested, analyzed: changedTypes } = take()!;
            logger.info(`efkit: restarting after ${file}`, { timestamp: true });
            const started = Date.now();
            await (await current).stop();
            // Saved while the old worker stopped: the new one reads it anyway.
            const late = take();
            const reload = requested || (late?.reload ?? false);
            if (changedTypes || late?.analyzed) {
              invalidateAnalyzed(environment, root);
            }
            current = boot();
            const outcome = await Promise.race([
              ready(current).then(
                () => "ready" as const,
                (error: unknown) => error,
              ),
              new Promise<"superseded">((resolve) => (superseded = () => resolve("superseded"))),
            ]);
            superseded = undefined;
            if (outcome === "superseded") {
              continue;
            }
            if (outcome !== "ready") {
              fail(outcome);
              continue;
            }
            logger.info(`efkit: restarted in ${Date.now() - started} ms`, { timestamp: true });
            if (reload || failed) {
              server.ws.send({ type: "full-reload" });
            }
            failed = false;
          }
        } finally {
          restarting = undefined;
        }
      };
      const restart = (file: string, reload: boolean) => {
        queued = {
          file,
          reload: reload || (queued?.reload ?? false),
          analyzed: analyzed.test(file) || (queued?.analyzed ?? false),
        };
        // A save while the previous one is still starting makes that start stale: stop it now.
        superseded?.();
        restarting ??= run();
      };
      const changed = (file: string) => {
        if (file.includes(`${sep}node_modules${sep}`) || !file.startsWith(root)) {
          return;
        }
        if (!serverSources.test(file)) {
          return;
        }
        // A module the browser also loads is hot-updated, or reloaded, by Vite itself.
        restart(file, !inBrowser(file));
      };
      // A module the application runs is the server environment's to update: a change it cannot
      // apply in place comes back from the worker as a reload. Any other file, and a file added or
      // removed, which can change what a glob lists, restarts the application, as does any save
      // after a start failed.
      const edited = (file: string) => {
        if (failed || !environment.moduleGraph.getModulesByFile(file)?.size) {
          changed(file);
        }
      };
      server.watcher.on("change", edited).on("add", changed).on("unlink", changed);
      server.httpServer?.once("close", () => void current.then((worker) => worker.stop()));

      // Vite answers the upgrades of its own hot-update channel; every other one is the application's.
      server.httpServer?.on("upgrade", async (incoming, socket, head) => {
        const protocol = incoming.headers["sec-websocket-protocol"] ?? "";
        if (/\bvite-(?:hmr|ping)\b/.test(protocol)) {
          return;
        }
        try {
          await restarting;
          proxyUpgrade((await ready(current)).port, incoming, socket, head);
        } catch {
          socket.destroy();
        }
      });

      return () => {
        server.middlewares.use(async (incoming, outgoing) => {
          try {
            await restarting;
            proxyRequest((await ready(current)).port, incoming, outgoing);
          } catch (error) {
            unavailable(incoming.headers.accept, server.config.base, error, outgoing);
          }
        });
      };
    },
  };
}
