import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer, type ModuleContext } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Effect } from "effect";

const Prefix = createToken<string>("greeting-prefix");

class GreetingService {
  constructor(private readonly prefix: string) {}

  greet(name: string) {
    return `${this.prefix}, ${name}!`;
  }
}

@On("greet")
class Greet {
  *handle() {
    const greetings = yield* serviceKey(GreetingService);
    return greetings.greet("Ada");
  }
}

@Module()
@UseLayer(Prefix, "Hello")
@UseLayer({
  token: GreetingService,
  *use() {
    return new GreetingService(yield* serviceKey(Prefix));
  },
})
@UseEvents({ handlers: [Greet] })
class AppModule {
  async onApplicationExecute(module: ModuleContext) {
    console.log(await module.get(EventBus).dispatch("greet"));
  }
}

await Effect.runPromise(createApplication(AppModule));
