import { Kafka, logLevel } from "kafkajs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";

const broker = process.env.EFKIT_TEST_KAFKA_BROKER;
if (!broker || process.env.EFKIT_TEST_KAFKA_DISPOSABLE !== "1") {
  throw new Error(
    "Set EFKIT_TEST_KAFKA_BROKER and EFKIT_TEST_KAFKA_DISPOSABLE=1 for a dedicated broker",
  );
}

const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
const admin = kafka.admin();
const created = [];
let child;
let done;
await admin.connect();
try {
  const existing = new Set(await admin.listTopics());
  await Promise.all(
    ["efkit-orders", "efkit-audit"].map(async (topic) => {
      if (existing.has(topic)) {
        throw new Error(`The dedicated broker already has topic ${topic}`);
      }
      const added = await admin.createTopics({
        topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
      });
      if (!added) {
        throw new Error(`Could not create topic ${topic}`);
      }
      created.push(topic);
    }),
  );
  child = spawn(process.execPath, ["dist/index.js"], {
    cwd: resolve("../../examples/example-kafka"),
    env: {
      ...process.env,
      BUN_OPTIONS: "--tsconfig-override tsconfig.json",
      KAFKA_BROKERS: broker,
      KAFKA_GROUP: `efkit-docs-${randomUUID()}`,
      KAFKA_DIRECT_INSTANCE: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (chunk) => (logs += chunk));
  child.stderr.on("data", (chunk) => (logs += chunk));
  done = once(child, "close");
  for (let attempt = 0; attempt < 300 && !/Consumed[\s\S]*Ada/.test(logs); attempt++) {
    if (child.exitCode !== null) {
      throw new Error(`Kafka example exited: ${logs}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.match(logs, /Consumed[\s\S]*Ada/, "Kafka example did not consume its published order");
  await Promise.all(
    created.map(async (topic) => {
      const offsets = await admin.fetchTopicOffsets(topic);
      assert.ok(
        offsets.some(({ high }) => BigInt(high) > 0n),
        `${topic} has no published record`,
      );
    }),
  );
  console.log("Verified the Kafka example publishes both records and consumes its order.");
} finally {
  try {
    if (child?.exitCode === null && child.signalCode === null) {
      child.kill("SIGINT");
      const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
      try {
        const [, signal] = await done;
        assert.notEqual(signal, "SIGKILL", "Kafka example did not shut down");
      } finally {
        clearTimeout(timer);
      }
    } else if (done) {
      await done;
    }
  } finally {
    try {
      if (created.length) {
        await admin.deleteTopics({ topics: created });
      }
    } finally {
      await admin.disconnect();
    }
  }
}
