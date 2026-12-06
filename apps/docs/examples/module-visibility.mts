import { bootstrap } from "@efkit/app/host";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";

class SharedMessage {
  read() {
    return "available";
  }
}

@Module()
@UseLayer(SharedMessage)
class MessageModule {}

@On("read-message")
class ReadMessage {
  *handle() {
    const message = yield* serviceKey(SharedMessage);
    return message.read();
  }
}

@Module()
@UseEvents({ handlers: [ReadMessage] })
class SiblingModule {}

@Module()
@UseModule(MessageModule)
@UseModule(SiblingModule)
class BlockedApp {}

try {
  const unexpected = await bootstrap(BlockedApp);
  await unexpected.shutdown();
  throw new Error("Expected sibling access to fail");
} catch (error) {
  if (!(error instanceof Error) || !error.message.includes("cannot access provider")) {
    throw error;
  }
  console.log("sibling access rejected");
}

@Module()
@UseModule(MessageModule)
@UseEvents({ handlers: [ReadMessage] })
class ConsumerModule {}

@Module()
@UseModule(ConsumerModule)
class AllowedApp {}

const app = await bootstrap(AllowedApp);
try {
  console.log(`direct import: ${await app.get(EventBus).dispatch("read-message")}`);
} finally {
  await app.shutdown();
}
