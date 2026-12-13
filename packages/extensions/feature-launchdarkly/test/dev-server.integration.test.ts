import type { ModuleContext } from "@efkit/core";
import type { LDClient } from "@launchdarkly/node-server-sdk";
import { createApplication } from "@efkit/app";
import { EventBus } from "@efkit/events";
import { basicLogger } from "@launchdarkly/node-server-sdk";
import { Effect } from "effect";
import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { launchDarkly } from "../src/index.js";
import { application } from "./support/application.js";
import { withDevServer } from "./support/dev-server.js";
import { freePort } from "./support/free-port.js";
import { ldcli } from "./support/ldcli.js";

/** Answers, in an event of its own, the branch the flag resolved to. */
const quote = (module: ModuleContext): Promise<string> =>
  module.get(EventBus).dispatch("checkout:quote") as Promise<string>;

/** The `close` of each client the SDK created, in creation order. */
const closes = vi.hoisted((): ReturnType<typeof vi.fn>[] => []);
vi.mock("@launchdarkly/node-server-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@launchdarkly/node-server-sdk")>();
  return {
    ...actual,
    init(...args: Parameters<typeof actual.init>) {
      const client = actual.init(...args) as LDClient;
      closes.push(vi.spyOn(client, "close"));
      return client;
    },
  };
});

const installed = spawnSync(ldcli, ["--version"]).status === 0;
const timeout = 30_000;
const logger = basicLogger({ level: "error" });

describe.skipIf(!installed)("LaunchDarkly dev-server", () => {
  it(
    "evaluates the flags the dev server serves and follows an override",
    async () =>
      withDevServer(async (server) => {
        await server.serve({ "checkout.experiment": "control" });
        await Effect.runPromise(
          createApplication(
            application(
              launchDarkly(server.project, {
                baseUri: server.url,
                streamUri: server.url,
                eventsUri: server.url,
                sendEvents: false,
                diagnosticOptOut: true,
                logger,
              }),
              async (module) => {
                expect(await quote(module)).toBe("Control");
                await server.override("checkout.experiment", "pilot");
                await vi.waitFor(async () => expect(await quote(module)).toBe("Pilot"), {
                  timeout: 10_000,
                });
              },
            ),
          ),
        );
      }),
    timeout,
  );

  it(
    "fails startup when the client cannot initialize, and closes the client",
    async () =>
      withDevServer(async (server) => {
        // Nothing listens on this port: the client cannot connect before its timeout.
        const unreachable = `http://127.0.0.1:${await freePort()}`;
        await expect(
          Effect.runPromise(
            createApplication(
              application(
                launchDarkly(server.project, {
                  baseUri: unreachable,
                  streamUri: unreachable,
                  eventsUri: unreachable,
                  timeout: 1,
                  logger,
                }),
                () => undefined,
              ),
            ),
          ),
        ).rejects.toThrow("waitForInitialization timed out");
        expect(closes.at(-1)).toHaveBeenCalledOnce();
      }),
    timeout,
  );
});
