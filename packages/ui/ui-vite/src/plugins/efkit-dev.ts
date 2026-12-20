import type { Plugin, ViteDevServer } from "vite";
import { sep } from "node:path";
import type { Worker } from "../lib/start-worker.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { proxyRequest } from "../lib/proxy-request.js";
import { proxyUpgrade } from "../lib/proxy-upgrade.js";
import { startWorker } from "../lib/start-worker.js";

/**
 * Development: Vite serves the browser's modules, assets and hot updates; every other request
 * goes to the Efkit application, which runs `main` in a child process. A change to a source file
 * restarts that process, and the browser reloads once the page it would see is the new one.
 */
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
      const { root, configFile } = server.config;
      if (!configFile) {
        throw new Error("efkit() runs the application in a child process: use a vite.config file");
      }
      let current: Promise<Worker> = startWorker({ root, configFile, main: options.main });
      let restarting: Promise<void> | undefined;

      const restart = (file: string, reload: boolean) => {
        restarting ??= (async () => {
          await (await current).stop();
          current = startWorker({ root, configFile, main: options.main });
          await (
            await current
          ).ready;
          restarting = undefined;
          if (reload) {
            server.ws.send({ type: "full-reload" });
          }
        })().catch((error) => server.config.logger.error(`efkit: restart failed: ${error}`));
        server.config.logger.info(`efkit: restarting after ${file}`, { timestamp: true });
      };
      const changed = (file: string) => {
        if (file.includes(`${sep}node_modules${sep}`) || !file.startsWith(root)) {
          return;
        }
        if (!serverSources.test(file)) {
          return;
        }
        // A module the browser also loads is hot-updated, or reloaded, by Vite itself.
        const inBrowser = server.environments.client.moduleGraph.getModulesByFile(file)?.size;
        restart(file, !inBrowser);
      };
      server.watcher.on("change", changed).on("add", changed).on("unlink", changed);
      server.httpServer?.once("close", () => void current.then((worker) => worker.stop()));

      // Vite answers the upgrades of its own hot-update channel; every other one is the application's.
      server.httpServer?.on("upgrade", async (incoming, socket, head) => {
        const protocol = incoming.headers["sec-websocket-protocol"] ?? "";
        if (/\bvite-(?:hmr|ping)\b/.test(protocol)) {
          return;
        }
        try {
          await restarting;
          const worker = await current;
          await worker.ready;
          proxyUpgrade(worker.port, incoming, socket, head);
        } catch {
          socket.destroy();
        }
      });

      return () => {
        server.middlewares.use(async (incoming, outgoing) => {
          try {
            await restarting;
            const worker = await current;
            await worker.ready;
            proxyRequest(worker.port, incoming, outgoing);
          } catch (error) {
            outgoing.statusCode = 502;
            outgoing.end(String(error));
          }
        });
      };
    },
  };
}
