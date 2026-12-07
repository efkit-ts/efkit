import { createApplication } from "@efkit/app";
import {
  createToken,
  DIContainer,
  Module,
  OperationScope,
  UseLayer,
  type ModuleContext,
} from "@efkit/core";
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
class AppModule {
  *onApplicationExecute(module: ModuleContext) {
    const container = module.get(DIContainer);
    const operations = module.get(OperationScope);
    const same = yield* operations.run(
      Effect.gen(function* () {
        const first = yield* container.resolve(Work);
        const second = yield* container.resolve(Work);
        return first === second;
      }),
    );
    const next = yield* operations.run(container.resolve(Work));
    const firstDraft = yield* container.resolve(Draft);
    const secondDraft = yield* container.resolve(Draft);
    console.log(`same request value: ${String(same)}`);
    console.log(`next request id: ${next.id}`);
    console.log(`distinct transient values: ${String(firstDraft !== secondDraft)}`);
  }
}

await Effect.runPromise(createApplication(AppModule));
