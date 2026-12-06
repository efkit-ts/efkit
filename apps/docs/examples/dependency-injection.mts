import { bootstrap } from "@efkit/app/host";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";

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
class AppModule {}

const app = await bootstrap(AppModule);
try {
  console.log(await app.get(EventBus).dispatch("greet"));
} finally {
  await app.shutdown();
}
