import { credentials, loadPackageDefinition } from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { io } from "socket.io-client";

const root = resolve("../..");
const directory = await mkdtemp(join(tmpdir(), "efkit-docs-hosts-"));

// Ports below the OS ephemeral range (Linux 32768+, macOS 49152+) cannot be handed to an
// outgoing connection between this check and the host binding the port.
async function freePort() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const port = 20000 + Math.floor(Math.random() * 10000);
    const server = createServer();
    server.listen(port, "127.0.0.1");
    try {
      await once(server, "listening");
    } catch {
      continue;
    }
    server.close();
    await once(server, "close");
    return port;
  }
  throw new Error("No free port found");
}

// Whether a freed port can be bound again depends on the OS. The host's contract is that
// it stops listening, so a new connection must be refused.
async function checkReleased(port) {
  const code = await new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve("connected");
    });
    socket.once("error", (error) => resolve(error.code ?? error.message));
  });
  assert.equal(code, "ECONNREFUSED", `port ${port} still accepts connections`);
}

async function runHost(example, options, use) {
  const child = spawn(process.execPath, [join(root, "examples", example, "dist/index.js")], {
    cwd: directory,
    env: { ...process.env, ...options },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (chunk) => (logs += chunk));
  child.stderr.on("data", (chunk) => (logs += chunk));
  const done = once(child, "close");
  try {
    for (let attempt = 0; attempt < 100 && !logs.includes("Application initialized"); attempt++) {
      if (child.exitCode !== null) {
        throw new Error(`${example} exited: ${logs}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(logs.includes("Application initialized"), `${example} did not start: ${logs}`);
    await use(logs);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      try {
        const [, signal] = await done;
        assert.notEqual(signal, "SIGKILL", `${example} did not shut down`);
      } finally {
        clearTimeout(timer);
      }
    } else {
      await done;
    }
  }
}

try {
  const generated = spawnSync(
    process.execPath,
    [
      join(root, "examples/example-grpc/dist/cli.js"),
      "schema:generate",
      "--type",
      "proto",
      "--module",
      "all",
    ],
    { cwd: directory, encoding: "utf8" },
  );
  if (generated.error) {
    throw generated.error;
  }
  assert.equal(generated.status, 0, generated.stderr);
  assert.doesNotMatch(generated.stdout + generated.stderr, /warning:.*skipped/i);
  const definition = loadSync(join(directory, "schemas/all/greeter.v1.proto"));
  const Greeter = loadPackageDefinition(definition).greeter.v1.Greeter;
  let grpcPort;
  await runHost("example-grpc", { GRPC_PORT: "0" }, async (logs) => {
    const match = logs.match(/gRPC server listening[\s\S]*?port:\s*(\d+)/);
    assert.ok(match, `gRPC port not reported: ${logs}`);
    grpcPort = Number(match[1]);
    const client = new Greeter(`127.0.0.1:${grpcPort}`, credentials.createInsecure());
    try {
      const reply = await new Promise((resolve, reject) => {
        client.SayHello({ name: "Ada" }, { deadline: Date.now() + 5000 }, (error, value) =>
          error ? reject(error) : resolve(value),
        );
      });
      assert.deepEqual(reply, { greeting: "Hello, Ada!" });
    } finally {
      client.close();
    }
  });
  await checkReleased(grpcPort);

  const trpcPort = await freePort();
  let socketPort = await freePort();
  while (socketPort === trpcPort) {
    socketPort = await freePort();
  }
  await runHost(
    "example-protocols",
    { TRPC_PORT: String(trpcPort), SOCKETIO_PORT: String(socketPort) },
    async () => {
      const input = encodeURIComponent(JSON.stringify({ name: "Ada" }));
      const response = await fetch(`http://127.0.0.1:${trpcPort}/hello?input=${input}`, {
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { result: { data: { greeting: "Hello Ada" } } });
      const rpc = await fetch(`http://127.0.0.1:${trpcPort}/jsonrpc`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"jsonrpc":"2.0","method":"hello","params":{"name":"Ada"},"id":1}',
        signal: AbortSignal.timeout(5000),
      });
      assert.deepEqual(await rpc.json(), {
        jsonrpc: "2.0",
        result: { greeting: "Hello Ada" },
        id: 1,
      });
      const socket = io(`http://127.0.0.1:${socketPort}`, {
        transports: ["websocket"],
        reconnection: false,
        timeout: 5000,
      });
      try {
        await new Promise((resolve, reject) => {
          socket.once("connect", resolve);
          socket.once("connect_error", reject);
        });
        assert.deepEqual(await socket.timeout(5000).emitWithAck("hello", { name: "Ada" }), {
          ok: true,
        });
      } finally {
        socket.close();
      }
    },
  );
  await checkReleased(trpcPort);
  await checkReleased(socketPort);
  console.log("Verified live gRPC, tRPC, JSON-RPC, Socket.IO, and listener cleanup examples.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
