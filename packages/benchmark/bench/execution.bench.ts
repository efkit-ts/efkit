import { Effect } from "effect";
import { defer, finalize, lastValueFrom, map, of } from "rxjs";
import { beforeAll, expect, it } from "vitest";

const options = { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 };
const key = Symbol("runtime-control");
let effectReleased = 0;
let rxReleased = 0;

function before(store: Map<symbol, number>): void {
  store.set(key, 41);
}

function handle(store: Map<symbol, number>): number {
  const value = store.get(key);
  if (value === undefined) {
    throw new Error("Missing runtime control state");
  }
  return value + 1;
}

function after(store: Map<symbol, number>, result: number): number {
  store.set(key, result + 1);
  return result + 1;
}

function release(store: Map<symbol, number>): void {
  if (store.get(key) !== 43) {
    throw new Error("Runtime control released before after hook");
  }
  store.clear();
}

const effectValue = Effect.sync(() => 42);
const rxValue = defer(() => of(42));
const effectScoped = Effect.scoped(
  Effect.flatMap(
    Effect.acquireRelease(
      Effect.sync(() => {
        const store = new Map<symbol, number>();
        before(store);
        return store;
      }),
      (store) =>
        Effect.sync(() => {
          release(store);
          effectReleased++;
        }),
    ),
    (store) =>
      Effect.map(
        Effect.sync(() => handle(store)),
        (result) => after(store, result),
      ),
  ),
);
const rxScoped = defer(() => {
  const store = new Map<symbol, number>();
  before(store);
  return of(store).pipe(
    map(handle),
    map((result) => after(store, result)),
    finalize(() => {
      release(store);
      rxReleased++;
    }),
  );
});

beforeAll(async () => {
  expect(await Effect.runPromise(effectValue)).toBe(42);
  expect(await lastValueFrom(rxValue)).toBe(42);
  expect(await Effect.runPromise(effectScoped)).toBe(43);
  expect(effectReleased).toBe(1);
  expect(await lastValueFrom(rxScoped)).toBe(43);
  expect(rxReleased).toBe(1);
});

const workloads = [
  {
    name: "synchronous value / Promise boundary",
    effect: () => Effect.runPromise(effectValue),
    rxjs: () => lastValueFrom(rxValue),
  },
  {
    name: "before-handler-after / fresh store / resource cleanup / Promise boundary",
    effect: () => Effect.runPromise(effectScoped),
    rxjs: () => lastValueFrom(rxScoped),
  },
];

for (const workload of workloads) {
  it(`Effect vs RxJS runtime control: ${workload.name}`, async ({ bench }) => {
    for (let round = 1; round <= 4; round++) {
      const entries = [
        { name: "Effect", run: workload.effect },
        { name: "RxJS", run: workload.rxjs },
      ];
      const ordered = round % 2 === 1 ? entries : entries.toReversed();
      await bench.compare(
        ...ordered.map((entry) => bench(`${entry.name} / round ${round}`, entry.run)),
        options,
      );
    }
  }, 120_000);
}
