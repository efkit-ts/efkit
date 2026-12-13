import type { Admin } from "kafkajs";

// A new single-node broker answers "coordinator is loading" for the first requests about a
// group, and the adapter's consumer does not restart after its first join fails.
export async function awaitCoordinator(admin: Admin, groupId: string, topic: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await admin.fetchOffsets({ groupId, topics: [topic] });
      return;
    } catch (error) {
      if (attempt >= 60) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
