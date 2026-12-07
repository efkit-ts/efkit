import type { ModuleContext } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/contracts";
import type { Adapter } from "@efkit/core/extension";
import { createToken, Module, UseLayer, UseModule } from "@efkit/core";
import { resolveAdapter } from "@efkit/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

interface Client {
  readonly name: string;
}

class ClientDriver {
  constructor(readonly client: Client) {}
}

interface SomeOptions extends Adapter<ClientDriver> {
  readonly label: string;
}

const Selected = createToken<ClientDriver>("selected-adapter");
const seen: string[] = [];
let direct: unknown;

@Module()
class SomeModule {
  static configure(options: LazyOptions<SomeOptions>) {
    return { module: SomeModule, options };
  }
  #adapters: { label: string; token: Token<ClientDriver> }[] = [];
  onStartupInit(module: ModuleContext<SomeOptions>) {
    this.#adapters = module.uses.map((use) => ({
      label: use.options!.label,
      token: resolveAdapter(module, use),
    }));
  }
  onStartupStart(module: ModuleContext<SomeOptions>) {
    for (const { label, token } of this.#adapters) {
      seen.push(`${label}:${module.get(token).client.name}`);
    }
    try {
      module.get(Selected);
    } catch (error) {
      direct = error;
    }
  }
}

describe("adapters", () => {
  it("hands the adapter an importer provides to the module that its options select", async () => {
    seen.length = 0;
    @Module()
    @UseLayer({
      token: Selected,
      *use() {
        return new ClientDriver({ name: "mine" });
      },
    })
    @UseModule(SomeModule.configure({ adapter: Selected, label: "first" }))
    class Mine {}
    await Effect.runPromise(createApplication(Mine));
    expect(seen).toEqual(["first:mine"]);
    expect(String(direct)).toContain("cannot access provider");
  });

  it("gives each use its own adapter", async () => {
    seen.length = 0;
    const Other = createToken<ClientDriver>("other-adapter");
    @Module()
    @UseLayer({
      token: Selected,
      *use() {
        return new ClientDriver({ name: "a" });
      },
    })
    @UseModule(SomeModule.configure({ adapter: Selected, label: "A" }))
    class A {}
    @Module()
    @UseLayer({
      token: Other,
      *use() {
        return new ClientDriver({ name: "b" });
      },
    })
    @UseModule(SomeModule.configure({ adapter: Other, label: "B" }))
    class B {}
    @Module()
    @UseModule(A, { shared: true })
    @UseModule(B, { shared: true })
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen.toSorted()).toEqual(["A:a", "B:b"]);
  });

  it("fails when the importer provides no adapter, or the options select none", async () => {
    @Module()
    @UseModule(SomeModule.configure({ adapter: Selected, label: "missing" }))
    class Missing {}
    await expect(Effect.runPromise(createApplication(Missing))).rejects.toThrow();
    @Module()
    @UseModule(SomeModule.configure({ label: "none" } as unknown as SomeOptions))
    class None {}
    await expect(Effect.runPromise(createApplication(None))).rejects.toThrow(
      "must select an adapter for SomeModule",
    );
  });
});
