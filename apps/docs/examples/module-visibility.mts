import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule, type ModuleContext } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Effect } from "effect";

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
  await Effect.runPromise(createApplication(BlockedApp));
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
class ConsumerModule {
  async onApplicationExecute(module: ModuleContext) {
    console.log(`direct import: ${await module.get(EventBus).dispatch("read-message")}`);
  }
}

await Effect.runPromise(createApplication(ConsumerModule));
