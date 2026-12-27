import type { Admin } from "kafkajs";

// KRaft acknowledges CreateTopics before the broker's metadata cache serves the topic, and kafkajs
// retries only LEADER_NOT_AVAILABLE while waiting for leaders. A new single-node broker also
// answers "coordinator is loading" for the first requests about a group, and the adapter's consumer
// does not restart after its first join fails.
export async function createTopic(admin: Admin, groupId: string, topic: string) {
  await admin.createTopics({
    topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
    waitForLeaders: false,
  });
  await retry(async () => {
    const { topics } = await admin.fetchTopicMetadata({ topics: [topic] });
    if (!topics[0]?.partitions.every((partition) => partition.leader >= 0)) {
      throw new Error(`Topic ${topic} has no leader yet`);
    }
  });
  await retry(() => admin.fetchOffsets({ groupId, topics: [topic] }));
}

async function retry(attempt: () => Promise<unknown>) {
  for (let count = 0; ; count++) {
    try {
      await attempt();
      return;
    } catch (error) {
      if (count >= 60) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
