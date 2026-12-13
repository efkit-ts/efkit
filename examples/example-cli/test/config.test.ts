import { createApplication } from "@efkit/app";
import { createToken, Module, UseLayer, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { LoggerModule } from "@efkit/logger";
import { Config, ConfigProvider, Effect, Logger, Redacted } from "effect";
import { describe, expect, it } from "vitest";
import { AppModule } from "../src/app.js";
import { config } from "../src/config/application.js";
import { CliModule } from "../src/infrastructure/cli/cli.module.js";
import { LoggingModule } from "../src/infrastructure/logging/logging.module.js";
import { GreetingModule } from "../src/modules/greeting/greeting.module.js";

const defaults = {
  name: "application",
  includeTimestamp: false,
  greetingPrefix: "Hello",
  greetingSuffix: "!",
};

const read = (env: Record<string, unknown>) =>
  Effect.runPromise(config.parse(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true })));

describe("CLI application settings", () => {
  it("applies every default when the variables are absent", async () => {
    await expect(read({})).resolves.toEqual(defaults);
  });

  it("reads the application name, timestamp flag and greeting affixes", async () => {
    await expect(
      read({
        APP_NAME: "custom",
        LOG_TIMESTAMP: "true",
        GREETING_PREFIX: "Hi",
        GREETING_SUFFIX: "?",
      }),
    ).resolves.toEqual({
      name: "custom",
      includeTimestamp: true,
      greetingPrefix: "Hi",
      greetingSuffix: "?",
    });
  });

  it.each(["TRUE", "1", "yes", ""])(
    "enables timestamps only for LOG_TIMESTAMP=true, not %j",
    async (LOG_TIMESTAMP) => {
      await expect(read({ LOG_TIMESTAMP })).resolves.toMatchObject({ includeTimestamp: false });
    },
  );

  it("keeps present but empty variables instead of defaulting them", async () => {
    await expect(read({ APP_NAME: "", GREETING_PREFIX: "", GREETING_SUFFIX: "" })).resolves.toEqual(
      {
        name: "",
        includeTimestamp: false,
        greetingPrefix: "",
        greetingSuffix: "",
      },
    );
  });

  it("leaves the module graph and the per-registration CLI options unchanged", () => {
    const graph = inspectModuleGraph(AppModule, metadata.fork(), [], { deferInjected: true });
    const cli = graph.uses.find((use) => use.owner === AppModule && use.module === CliModule);
    const options = cli?.options as { commands?: readonly { name: string }[] } | undefined;

    expect(graph.root).toBe(AppModule);
    expect(graph.uses.some((use) => use.deferred)).toBe(false);
    // The root installs the one logger; the logging module only builds it.
    expect(graph.uses.filter((use) => use.owner === AppModule).map((use) => use.module)).toEqual([
      LoggerModule,
      LoggingModule,
      GreetingModule,
      CliModule,
    ]);
    expect(options?.commands?.map((command) => command.name)).toEqual(["GreetCommand"]);
  });

  it("keeps an application-supplied secret redacted until its owning adapter unwraps it", async () => {
    const application = Config.all({
      name: Config.String("APP_NAME").pipe(Config.withDefault("application")),
      token: Config.Redacted("API_TOKEN"),
    });
    const settings = await Effect.runPromise(
      application.parse(
        ConfigProvider.fromUnknown({ APP_NAME: "billing", API_TOKEN: "synthetic-secret" }),
      ),
    );
    expect(JSON.stringify(settings)).toBe('{"name":"billing","token":"<redacted>"}');

    const messages: unknown[] = [];
    const logger = Logger.layer([Logger.make(({ message }) => messages.push(message))]);
    Effect.runSync(Effect.log("settings", settings).pipe(Effect.provide(logger)));
    expect(JSON.stringify(messages)).toBe('[["settings",{"name":"billing","token":"<redacted>"}]]');

    const received: Redacted.Redacted[] = [];
    const MailClient = createToken<string>("mail-client");
    const createMailerModule = (mailer: { readonly token: Redacted.Redacted }) => {
      @Module()
      @UseLayer({
        token: MailClient,
        *use() {
          return yield* Effect.sync(() => {
            received.push(mailer.token);
            return "connected";
          });
        },
      })
      class MailerModule {}
      return MailerModule;
    };
    @Module()
    @UseModule(createMailerModule({ token: settings.token }))
    class Root {}
    await Effect.runPromise(createApplication(Root).pipe(Effect.provide(logger)));
    expect(JSON.stringify(messages)).not.toContain("synthetic-secret");
    expect(received).toEqual([settings.token]);
    expect(received.map(String)).toEqual(["<redacted>"]);
    expect(received.map(Redacted.value)).toEqual(["synthetic-secret"]);
  });
});
