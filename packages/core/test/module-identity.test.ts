import { describe, expect, expectTypeOf, it } from "vitest";
import type { ModuleContext } from "../src/contracts.js";
import type { LazyOptions } from "../src/extension.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { metadata } from "../src/extension.js";
import {
  ConfigService,
  Module,
  SettingsService,
  UseLayer,
  UseModule,
  createToken,
  serviceKey,
} from "../src/index.js";
import { openRuntime } from "./support/open-runtime.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@acme/identity-audit": { readonly timeout?: number };
    readonly "@other/identity-audit": { readonly retries?: number };
    readonly "@app/identity-local": { readonly label?: string };
    readonly "identity-efkit": { readonly rate?: number };
  }
}

interface Options {
  readonly label: string;
}

const Audit = createToken<unknown>("identity/audit");
const Other = createToken<unknown>("identity/other");
const Efkit = createToken<unknown>("identity/efkit");
const Combined = createToken<unknown>("identity/combined");

describe("module identity", () => {
  it("keys a settings value by identity, unqualified only under efkit", () => {
    const read = (module: ModuleContext) => {
      const audit = module.getModuleSetting("@acme/identity-audit");
      expectTypeOf(audit).toEqualTypeOf<{ readonly timeout?: number }>();
      expectTypeOf(module.getModuleSetting("@other/identity-audit")).toEqualTypeOf<{
        readonly retries?: number;
      }>();
      expectTypeOf(module.getModuleSetting("@app/identity-local")).toEqualTypeOf<{
        readonly label?: string;
      }>();
      expectTypeOf(module.getModuleSetting("identity-efkit")).toEqualTypeOf<{
        readonly rate?: number;
      }>();
      expectTypeOf(module.hasModuleSetting("@acme/identity-audit")).toEqualTypeOf<boolean>();
      void [
        // @ts-expect-error The efkit namespace gives an unqualified key.
        module.getModuleSetting("@efkit/identity-efkit"),
        // @ts-expect-error Undeclared keys are unknown.
        module.getModuleSetting("identityUndeclared"),
        // @ts-expect-error Another key's field.
        audit.retries,
        // @ts-expect-error A host setting.
        audit.name,
      ];
    };
    void read;
  });

  it("rejects a malformed identity and one given without the other", () => {
    for (const options of [
      { namespace: "acme" },
      { name: "corp" },
      { namespace: "@acme", name: "corp" },
      { namespace: "acme/corp", name: "x" },
      { namespace: "acme", name: "corp:main" },
      { namespace: "", name: "corp" },
      { namespace: "acme", name: "" },
    ]) {
      expect(() => Module(options as never)(class {})).toThrow(TypeError);
    }
    expect(Module({ namespace: "acme", name: "corp" })(class {})).toBeUndefined();
  });

  it("rejects two classes claiming one identity before init, while one class may be used repeatedly", () => {
    @Module({ namespace: "acme", name: "identity-duplicate" })
    class First {}
    @Module({ namespace: "acme", name: "identity-duplicate" })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(First)
    class Repeated {}
    expect(() => createModuleGraph(Repeated, metadata.snapshot())).not.toThrow();
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    expect(() => createModuleGraph(Root, metadata.snapshot())).toThrow(
      'Module identity "@acme/identity-duplicate" is declared by both First and Second',
    );
  });

  it("lets each module read only its own value, whatever the import order", async () => {
    @Module({ namespace: "acme", name: "identity-audit" })
    @UseLayer({
      token: Audit,
      *use() {
        const settings = yield* serviceKey(SettingsService);
        expect(() => settings.hasModuleSetting("@other/identity-audit" as never)).toThrow(
          TypeError,
        );
        return settings.getModuleSetting("@acme/identity-audit");
      },
    })
    class Acme {}
    @Module({ namespace: "other", name: "identity-audit" })
    @UseLayer({
      token: Other,
      *use() {
        return (yield* serviceKey(SettingsService)).getModuleSetting("@other/identity-audit");
      },
    })
    class OtherModule {}
    @Module({ namespace: "efkit", name: "identity-efkit" })
    @UseLayer({
      token: Efkit,
      *use() {
        return (yield* serviceKey(SettingsService)).getModuleSetting("identity-efkit");
      },
    })
    class EfkitOwner {}
    @Module()
    class Plain {}
    for (const order of [
      [Acme, OtherModule, EfkitOwner],
      [EfkitOwner, OtherModule, Acme],
    ]) {
      @Module()
      @UseModule(order[0]!)
      @UseModule(order[1]!)
      @UseModule(order[2]!)
      @UseModule(Plain)
      class Root {}
      const services = await openRuntime(Root, {
        "@acme/identity-audit": { timeout: 1 },
        "@other/identity-audit": { retries: 2 },
        "identity-efkit": { rate: 3 },
      });
      expect([services.get(Audit), services.get(Other), services.get(Efkit)]).toEqual([
        { timeout: 1 },
        { retries: 2 },
        { rate: 3 },
      ]);
      expect(() =>
        services.getFor(Plain, ConfigService).hasModuleSetting("identity-efkit" as never),
      ).toThrow("Plain has no module identity");
      await services.close();
    }
  });

  it("shares one application value across repeated uses that keep separate registration options", async () => {
    @Module({ namespace: "app", name: "identity-local" })
    @UseLayer({
      token: Combined,
      *use() {
        const settings = yield* serviceKey(SettingsService);
        return [settings.getModuleConfig(), settings.getModuleSetting("@app/identity-local")];
      },
    })
    class Shared {
      static configure(options: LazyOptions<Options>) {
        return { module: Shared, options };
      }
    }
    @Module()
    @UseModule(Shared.configure({ label: "one" }))
    class First {}
    @Module()
    @UseModule(Shared.configure({ label: "two" }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    const services = await openRuntime(Root, { "@app/identity-local": { label: "application" } });
    expect(services.get(Combined)).toEqual([
      [{ label: "one" }, { label: "two" }],
      { label: "application" },
    ]);
    await services.close();
  });
});
