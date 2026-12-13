import { Effect, FileSystem } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DotenvConfigAdapter, LoadedConfig } from "../src/index.js";

const files = (contents: Record<string, string>) =>
  // @effect-diagnostics-next-line unstableApiUsage:off
  FileSystem.makeNoop({
    exists: (path) => Effect.succeed(path in contents),
    readFileString: (path) => Effect.succeed(contents[path] ?? ""),
  });

const load = (adapter: DotenvConfigAdapter, fs?: FileSystem.FileSystem) => {
  const effect = adapter.load();
  return Effect.runPromise(fs ? Effect.provideService(effect, FileSystem.FileSystem, fs) : effect);
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("DotenvConfigAdapter", () => {
  it("flattens dotenv entries, keeping underscores and quoted values, under the environment", async () => {
    vi.stubEnv("DB_HOST", "from-process");
    const values = await load(
      new DotenvConfigAdapter(),
      files({
        ".env":
          'DB_HOST=from-file\nDB_PORT=5432\nGREETING="hello # world"\nlist_0=a\nlist_1=b\nEMPTY=\n',
      }),
    );
    expect(values).toMatchObject({
      DB_HOST: "from-process",
      DB_PORT: "5432",
      GREETING: "hello # world",
      list_0: "a",
      list_1: "b",
      EMPTY: "",
    });
  });

  it("ranks the process environment, then .env.{mode}.local, .env.local, .env.{mode} and .env", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FROM_PROCESS", "process");
    const values = await load(
      new DotenvConfigAdapter(),
      files({
        ".env": "A=base\nB=base\nC=base\nD=base\nFROM_PROCESS=base\n",
        ".env.production": "B=mode\nC=mode\nD=mode\nFROM_PROCESS=mode\n",
        ".env.local": "C=local\nD=local\n",
        ".env.production.local": "D=mode-local\nFROM_PROCESS=mode-local\n",
        ".env.development": "A=ignored\n",
      }),
    );
    expect(values).toMatchObject({
      A: "base",
      B: "mode",
      C: "local",
      D: "mode-local",
      FROM_PROCESS: "process",
    });
  });

  it("reads only the unmoded files when NODE_ENV is unset, skipping absent ones", async () => {
    vi.stubEnv("NODE_ENV", "");
    vi.stubEnv("ONLY_ENV", "1");
    expect(await load(new DotenvConfigAdapter(), files({}))).toMatchObject({ ONLY_ENV: "1" });
    const values = await load(
      new DotenvConfigAdapter(),
      files({ ".env": "X=base\nY=base\n", ".env.local": "Y=local\n", ".env.production": "X=no\n" }),
    );
    expect(values).toMatchObject({ X: "base", Y: "local" });
  });

  it("lets a subclass name its own files, highest priority first", async () => {
    class Named extends DotenvConfigAdapter {
      override files() {
        return ["config/override.env", "config/base.env"];
      }
    }
    const values = await load(
      new Named(),
      files({ "config/base.env": "K=base\nL=base\n", "config/override.env": "K=override\n" }),
    );
    expect(values).toMatchObject({ K: "override", L: "base" });
  });
});

describe("LoadedConfig", () => {
  it("deep-merges the mapped settings over the defaults without changing them", () => {
    const defaults = Object.freeze({
      app: Object.freeze({ name: "orders", logger: Object.freeze({ level: "Info" as const }) }),
    });
    const merged = new LoadedConfig({ FORMAT: "json", NAME: undefined }).merge(
      defaults,
      (env: Record<string, string | undefined>) => ({
        app: { name: env.NAME, logger: { format: env.FORMAT as "json" } },
      }),
    );
    expect(merged).toEqual({ app: { name: "orders", logger: { level: "Info", format: "json" } } });
    expect(defaults.app.logger).toEqual({ level: "Info" });
  });
});
