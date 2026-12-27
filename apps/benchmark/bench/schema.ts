import { spawn } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const modes = ["baseline", "jit", "aot", "mix"] as const;
type Mode = (typeof modes)[number];

const scriptPath = fileURLToPath(import.meta.url);
const aotUrl = new URL("./schema-aot.generated.mjs", import.meta.url);
const aotPath = fileURLToPath(aotUrl);

const input = {
  id: 1,
  name: "alice",
  email: "a@example.com",
  tags: ["x", "y", "z"],
  active: true,
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

async function generateAOT(): Promise<void> {
  const { SchemaAOTCompiler } = await import("effect/schema");
  const { User } = await import("./schema-model.js");
  const source = SchemaAOTCompiler.compile([{ ast: User.ast, operations: ["decode"] }]);
  await writeFile(
    aotPath,
    `import { User } from "./schema-model.js";\n${source}\ninstall([User.ast]);\n`,
  );
}

async function measure(): Promise<{ user: number; dynamic: number }> {
  const { Effect, Schema } = await import("effect");
  const { User } = await import("./schema-model.js");
  const Dynamic = Schema.Struct({
    id: Schema.Number,
    name: Schema.String,
    email: Schema.String,
    tags: Schema.Array(Schema.String),
    active: Schema.Boolean,
  });
  const decodeUser = Schema.decodeUnknownEffect(User);
  const decodeDynamic = Schema.decodeUnknownEffect(Dynamic);
  const run = (decode: (value: unknown) => unknown) =>
    Effect.runSync(decode(input) as Parameters<typeof Effect.runSync>[0]);
  for (let i = 0; i < 100_000; i++) {
    run(decodeUser);
    run(decodeDynamic);
  }
  const measureOne = (decode: (value: unknown) => unknown) => {
    const operations = 200_000;
    const started = performance.now();
    for (let i = 0; i < operations; i++) {
      run(decode);
    }
    return ((performance.now() - started) * 1e6) / operations;
  };
  return { user: measureOne(decodeUser), dynamic: measureOne(decodeDynamic) };
}

async function runChild(mode: Mode): Promise<void> {
  if (mode === "aot" || mode === "mix") {
    await import(aotUrl.href);
  }
  if (mode === "jit" || mode === "mix") {
    await import("@efkit/schema/jit");
  }
  const result = await measure();
  process.stdout.write(`${JSON.stringify({ mode, ...result })}\n`);
}

async function runMode(mode: Mode): Promise<{ user: number; dynamic: number }> {
  const child = spawn(process.execPath, [scriptPath, mode], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (code !== 0) {
    throw new Error(`Schema benchmark child failed for ${mode} (exit ${code})`);
  }
  const lines = output.trim().split("\n");
  const parsed = JSON.parse(lines.at(-1)!) as { user: number; dynamic: number };
  return { user: parsed.user, dynamic: parsed.dynamic };
}

async function main(): Promise<void> {
  await generateAOT();
  try {
    const samples: Record<Mode, { user: number[]; dynamic: number[] }> = {
      baseline: { user: [], dynamic: [] },
      jit: { user: [], dynamic: [] },
      aot: { user: [], dynamic: [] },
      mix: { user: [], dynamic: [] },
    };
    const rounds = 5;
    for (let round = 0; round < rounds; round++) {
      const order = modes.map((_, index) => modes[(index + round) % modes.length]!);
      for (const mode of order) {
        const result = await runMode(mode);
        samples[mode].user.push(result.user);
        samples[mode].dynamic.push(result.dynamic);
      }
    }
    const medians = Object.fromEntries(
      modes.map((mode) => [
        mode,
        { user: median(samples[mode].user), dynamic: median(samples[mode].dynamic) },
      ]),
    ) as Record<Mode, { user: number; dynamic: number }>;
    const baseline = medians.baseline;
    const runtime =
      "bun" in process.versions
        ? `Bun ${process.versions.bun}`
        : `Node.js ${process.versions.node}`;
    console.log(`Schema compiler self-benchmark — decodeUnknownEffect, warmed median ns/op`);
    console.log(`Runtime: ${runtime}; 5 rounds, 200k operations per sample; lower is better`);
    console.log(`Mode       Exported schema       Dynamic schema`);
    for (const mode of modes) {
      const row = medians[mode];
      const speedup = (value: number, base: number) => `${(base / value).toFixed(2)}x`;
      console.log(
        `${mode.padEnd(10)} ${row.user.toFixed(1).padStart(7)} ns (${speedup(row.user, baseline.user)})  ` +
          `${row.dynamic.toFixed(1).padStart(7)} ns (${speedup(row.dynamic, baseline.dynamic)})`,
      );
    }
  } finally {
    await rm(aotPath, { force: true });
  }
}

const mode = process.argv[2];
if (mode === undefined) {
  await main();
} else if ((modes as readonly string[]).includes(mode)) {
  await runChild(mode as Mode);
} else {
  throw new Error(`Unknown schema benchmark mode: ${mode}`);
}
