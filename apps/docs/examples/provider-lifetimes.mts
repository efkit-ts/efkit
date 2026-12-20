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

class Draft {} // NOSONAR: empty class is a DI token

class WorkItem {
  readonly id = ++nextId;
}

@Module()
@UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
@UseLayer({
  token: Work,
  lifetime: "request",
  use: WorkItem,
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
  #same = false;
  #next = 0;

  *onStartupStart(module: ModuleContext) {
    const container = module.get(DIContainer);
    const operations = module.get(OperationScope);
    // Each operations.run call is one operation: its request value releases
    // when the operation ends. Startup hooks have no operation of their own.
    this.#same = yield* operations.run(
      Effect.gen(function* () {
        const first = yield* container.resolve(Work);
        const second = yield* container.resolve(Work);
        return first === second;
      }),
    );
    this.#next = (yield* operations.run(container.resolve(Work))).id;
  }

  *onApplicationExecute(module: ModuleContext) {
    const container = module.get(DIContainer);
    const firstDraft = yield* container.resolve(Draft);
    const secondDraft = yield* container.resolve(Draft);
    console.log(`same request value: ${String(this.#same)}`);
    console.log(`next request id: ${this.#next}`);
    console.log(`distinct transient values: ${String(firstDraft !== secondDraft)}`);
  }
}

await Effect.runPromise(createApplication(AppModule));
