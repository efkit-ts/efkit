import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { Agent, request } from "node:http";
import { fileURLToPath } from "node:url";
import * as Uws from "uWebSockets.js";
import WebSocket from "ws";
import type { Cell, Work } from "../suite/workload.js";
import { busyCpuMicros } from "../suite/cpu.js";
import { startEffex } from "../suite/effex.js";
import { eventBatches } from "../suite/event-batch.js";
import { sampling } from "../suite/sampling.js";
import { workload } from "../suite/workload.js";

/**
 * uWS routing experiment (transport plan item 1, revised):
 *
 *   1 (published): app.ws message -> parse -> eventBus.dispatch(name)
 *   2 (this experiment): register one `__message/<event>` POST route per
 *      declared event; the route runs that event's compiled lifecycle under
 *      the ws/messaging MessageLifecycle. Per frame, either
 *        2.1 invoke the route directly — `app.invoke("__message/<event>")`
 *            with no socket and no fetch; or
 *        2.2 POST to it over a persistent loopback keep-alive pool.
 *
 * Map mixes only (`__message/<event>` paths are literal); pattern mixes keep
 * the trie and are N/A. Each arm runs isolated in its own child process; the
 * parent rotates arm order across rounds. Audits stay on. Diagnostic
 * harness: labelled experiment cells, never part of the published matrix.
 */

const rounds = Number(process.env.BENCH_ROUNDS ?? 5);
const decoder = new TextDecoder();
const encoder = new TextEncoder();

const encodeReply = (message: unknown): string =>
  JSON.stringify(
    typeof message === "object" &&
      message !== null &&
      "eventName" in (message as Record<string, unknown>)
      ? {
          event: (message as { eventName: string }).eventName,
          data: (message as { data: unknown }).data,
        }
      : message,
  );

type Variant = "published" | "direct-invoke" | "fetch";
type Result = { operations: number; opsPerSecond: number; cpuPerOpMicros: number };
/** Runs one event's compiled lifecycle and resolves with the encoded reply. */
type RunEvent = (event: string, data: Uint8Array | string) => Promise<string>;

interface ExperimentServer {
  readonly port: number;
  /** Direct invoke of a registered `__message/<event>` route: no socket, no fetch. */
  readonly invoke: RunEvent;
  readonly close: () => void;
}

/**
 * Raw uWS app with one literal `__message/<event>` POST route per event plus
 * a ws endpoint. The POST route and `invoke` share `run`; `onFrame` decides
 * how a ws frame reaches its route (direct invoke or loopback POST).
 */
function experimentServer(
  events: readonly string[],
  run: RunEvent,
  onFrame: (frame: string, send: (reply: string) => void, invoke: RunEvent, event: string) => void,
): Promise<ExperimentServer> {
  return new Promise((resolve, reject) => {
    const app = Uws.App();
    const post = (event: string) => {
      app.post(`/__message/${event}`, (response) => {
        // uWS forbids returning without responding or attaching an abort
        // handler; register it before the async body read and completion.
        let aborted = false;
        response.onAborted(() => {
          aborted = true;
        });
        const chunks: Uint8Array[] = [];
        response.onData((chunk, isLast) => {
          chunks.push(new Uint8Array(chunk.slice(0)));
          if (!isLast) {
            return;
          }
          const body = chunks.length === 1 ? chunks[0]! : concat(chunks);
          run(event, body).then(
            (reply) => {
              if (!aborted) {
                response.writeHeader("content-type", "application/json").end(reply);
              }
            },
            (error) => {
              console.error("route failed", error);
              if (!aborted) {
                response.writeStatus("500 Internal Server Error").end();
              }
            },
          );
        });
      });
    };
    for (const event of events) {
      post(event);
    }
    app.ws("/*", {
      upgrade: (response, request, context) => {
        response.upgrade(
          {},
          request.getHeader("sec-websocket-key"),
          request.getHeader("sec-websocket-protocol"),
          request.getHeader("sec-websocket-extensions"),
          context,
        );
      },
      message: (socket, data) => {
        const frame = decoder.decode(data);
        const event = JSON.parse(frame).event;
        onFrame(
          frame,
          (reply) => socket.send(reply, false),
          (name, payload) => run(name, payload),
          event,
        );
      },
    });
    app.any("/*", (response) => {
      response.writeStatus("404 Not Found").end();
    });
    app.listen(workload.host, 0, (token) => {
      if (!token) {
        reject(new Error("Experiment server failed to listen"));
        return;
      }
      resolve({
        port: Uws.us_socket_local_port(token),
        invoke: run,
        close: () => Uws.us_listen_socket_close(token),
      });
    });
  });
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/** One loopback POST onto a registered route over a persistent connection. */
function fetchPost(port: number, event: string, body: Uint8Array | string): Promise<string> {
  const bytes = typeof body === "string" ? encoder.encode(body) : body;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: workload.host,
        port,
        path: `/__message/${event}`,
        method: "POST",
        agent: fetchPost.agent,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(bytes.length),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (chunk: string) => {
          text += chunk;
        });
        res.once("end", () => resolve(text));
      },
    );
    req.once("error", reject);
    req.end(bytes);
  });
}
fetchPost.agent = new Agent({ keepAlive: true, maxSockets: sampling.lanes });

async function wsLane(port: number, frame: string) {
  const socket = new WebSocket(`ws://${workload.host}:${port}${workload.path}`, {
    perMessageDeflate: false,
    handshakeTimeout: 5000,
  });
  await once(socket, "open");
  return {
    call: () =>
      new Promise<void>((resolve, reject) => {
        once(socket, "message").then(() => resolve(), reject);
        socket.send(frame);
      }),
    close: () => socket.terminate(),
  };
}

async function runVariant(
  transport: "WebSocket" | "Messaging",
  count: number,
  variant: Variant,
): Promise<Result> {
  const batch = { count, mix: "map" as const };
  const cell: Cell = { transport, profile: "Bare", stack: "Effex/uWS", events: batch };
  const work = workload.prepare(cell) as Work;
  const wired = await startEffex(cell, work);
  const events = Array.from({ length: count }, (_, index) =>
    eventBatches.names(batch, "WebSocket").key(index),
  );
  const mid = events[Math.floor(count / 2)]!;
  const invoke = wired.invoke!;
  const run: RunEvent = async (_event, data) => encodeReply(await invoke(data));
  const onFrame =
    variant === "direct-invoke"
      ? (frame: string, send: (reply: string) => void, direct: RunEvent, event: string) => {
          direct(event, frame).then(send, (error) => {
            console.error("direct arm failed", error);
          });
        }
      : (frame: string, send: (reply: string) => void, _direct: RunEvent, event: string) => {
          void _direct;
          fetchPost(server!.port, event, frame).then(
            (body) => {
              try {
                send(body);
              } catch {
                // lane closed between completion and reply
              }
            },
            (error) => {
              console.error("fetch arm failed", error);
            },
          );
        };
  const server = variant === "published" ? undefined : await experimentServer(events, run, onFrame);
  // Messaging arms target the batch's middle event; the published deliver
  // path decodes the same bytes through the fixture's mock adapter codec.
  const record = workload.recordFor(mid);
  const closers: (() => void)[] = [];
  try {
    let audit: () => Promise<void>;
    let pair: (() => Promise<void>) | undefined;
    let lanes: (() => Promise<void>)[];
    if (transport === "Messaging") {
      if (variant === "published") {
        const deliver = wired.deliver!;
        audit = () => deliver(record);
        lanes = Array.from({ length: sampling.lanes }, () => deliver.bind(undefined, record));
      } else if (variant === "direct-invoke") {
        const direct = server!.invoke;
        audit = async () => {
          await direct(mid, record.value);
        };
        lanes = Array.from({ length: sampling.lanes }, () => async () => {
          await direct(mid, record.value);
        });
      } else {
        const port = server!.port;
        audit = async () => {
          await fetchPost(port, mid, record.value);
        };
        lanes = Array.from({ length: sampling.lanes }, () => async () => {
          await fetchPost(port, mid, record.value);
        });
      }
    } else {
      const frame = workload.frameFor(events[0]!);
      const port = variant === "published" ? wired.port! : server!.port;
      const lane = await wsLane(port, frame);
      closers.push(lane.close);
      audit = lane.call;
      // Two connections carry the overlapping context-audit pair, matching
      // the published client; a serial per-connection loop would wait on
      // itself. Measurement fills up to the sampling width.
      const overlap = await wsLane(port, frame);
      closers.push(overlap.close);
      pair = overlap.call;
      lanes = [lane.call, overlap.call];
      while (lanes.length < sampling.lanes) {
        const extra = await wsLane(port, frame);
        closers.push(extra.close);
        lanes.push(extra.call);
      }
    }
    await audit();
    work.finishAudit();
    work.contextAudit.start();
    // The overlapping pair spans two connections on socket transports: one
    // connection processes frames sequentially, so pairing on a single lane
    // would wait on itself (the published client uses two lanes too).
    await Promise.all([audit(), pair ? pair() : audit()]);
    work.contextAudit.finish();
    const cpuStart = process.cpuUsage();
    const sample = await sampling.measure(lanes);
    return { ...sample, cpuPerOpMicros: busyCpuMicros(cpuStart) / sample.operations };
  } finally {
    server?.close();
    for (const close of closers) {
      close();
    }
    await wired.close();
  }
}

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const rate = (sample: { opsPerSecond: number }) => Math.round(sample.opsPerSecond);
const pct = (value: number, base: number) =>
  `${value >= base ? "+" : ""}${(((value - base) / base) * 100).toFixed(1)}%`;

async function main() {
  if (process.argv[2] === "--child") {
    const [transport, count, variant] = process.argv.slice(3) as [string, string, Variant];
    assert(
      transport === "WebSocket" || transport === "Messaging",
      "Experiment covers ws/messaging only",
    );
    const result = await runVariant(transport, Number(count), variant);
    process.send!(result);
    return;
  }
  console.log(`uWS routing experiment — ${rounds} rounds, audits on, map mixes only`);
  const summary: string[] = [];
  const combos: [string, number][] = [
    ["WebSocket", 1],
    ["WebSocket", 32],
    ["WebSocket", 512],
    ["Messaging", 1],
    ["Messaging", 32],
    ["Messaging", 512],
  ];
  const variants: Variant[] = ["published", "direct-invoke", "fetch"];
  for (const [transport, count] of combos) {
    const arms: Record<Variant, number[]> = { published: [], "direct-invoke": [], fetch: [] };
    for (let round = 0; round < rounds; round++) {
      const offset = round % variants.length;
      const order = [...variants.slice(offset), ...variants.slice(0, offset)];
      for (const variant of order) {
        const child = fork(
          fileURLToPath(new URL(import.meta.url)),
          ["--child", transport, String(count), variant],
          {
            env: { ...process.env, NODE_ENV: "production" },
            stdio: ["inherit", "inherit", "inherit", "ipc"],
          },
        );
        const [message] = (await once(child, "message")) as unknown as [Result];
        const exit = once(child, "exit");
        child.disconnect();
        await exit;
        arms[variant].push(rate(message));
        console.log(
          `round ${round + 1} ${transport} ${count}/map ${variant}: ${rate(message)} ops/s (${message.cpuPerOpMicros.toFixed(2)} us cpu/op)`,
        );
      }
    }
    const published = median(arms.published);
    const direct = median(arms["direct-invoke"]);
    const fetched = median(arms.fetch);
    summary.push(
      `${transport} ${count}/map: published ${published} | direct-invoke ${direct} (${pct(direct, published)}) | fetch ${fetched} (${pct(fetched, published)}) ops/s`,
    );
  }
  console.log("\nmedians (percent vs published):");
  for (const line of summary) {
    console.log(line);
  }
}

await main();
