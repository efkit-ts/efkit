import { bootstrap } from "@efkit/app/host";
import { createToken, DIContainer, Module, OperationScope, UseLayer } from "@efkit/core";
import { Effect } from "effect";

const Work = createToken<{ readonly id: number }>("example/work");
const Resource = createToken<{ readonly name: string }>("example/resource");
let nextId = 0;

class Draft {}

@Module()
@UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
@UseLayer({
  token: Work,
  lifetime: "request",
  *use() {
    return { id: ++nextId };
  },
  dispose(work) {
    console.log(`released request ${work.id}`);
  },
})
@UseLayer({
  token: Resource,
  use: { name: "application" },
  dispose(resource) {
    console.log(`released ${resource.name}`);
  },
})
class AppModule {}

const app = await bootstrap(AppModule);
try {
  const container = app.get(DIContainer);
  const operations = app.get(OperationScope);
  const same = await Effect.runPromise(
    operations.run(
      Effect.gen(function* () {
        const first = yield* container.resolve(Work);
        const second = yield* container.resolve(Work);
        return first === second;
      }),
    ),
  );
  const next = await Effect.runPromise(operations.run(container.resolve(Work)));
  const firstDraft = await Effect.runPromise(container.resolve(Draft));
  const secondDraft = await Effect.runPromise(container.resolve(Draft));
  console.log(`same request value: ${String(same)}`);
  console.log(`next request id: ${next.id}`);
  console.log(`distinct transient values: ${String(firstDraft !== secondDraft)}`);
} finally {
  await app.shutdown();
}
