import type { UiComponent, UiEnvironment } from "@efkit/ui-platform";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple";
import { createUiClientEnvironment } from "@efkit/ui-platform-ripple/client";
import { Effect, Layer } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { Counter, Slow } from "../fixtures/client.tsrx";
import { Greeter } from "../fixtures/greeter";
import { resources } from "../fixtures/resources";

const greeter = (hello: (name: string) => string) => Layer.succeed(Greeter, { hello });

/** The environment of the browser: one Layer, built once, as the client entry builds it. */
const client = (layer: Layer.Layer<never, never, never>) => createUiClientEnvironment(layer);

/** What the adapter's root does: sets the environment, then renders the component. */
function rooted(
  component: UiComponent,
  environment: UiEnvironment,
  props: Record<string, unknown>,
) {
  return () => {
    RippleUiEnvironment.set(environment);
    return component(props as never);
  };
}

const targets: HTMLElement[] = [];
const unmounts: (() => void)[] = [];

function target(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  targets.push(element);
  return element;
}

function mountIn(
  component: UiComponent,
  environment: UiEnvironment,
  props: Record<string, unknown>,
) {
  const unmount = mount(rooted(component, environment, props) as Parameters<typeof mount>[0], {
    target: target(),
  });
  unmounts.push(unmount);
  return unmount;
}

/** Lets Ripple flush its effects and the queries settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
  for (const element of targets.splice(0)) {
    element.remove();
  }
});

describe("Ripple components in the browser", () => {
  it("resolve an Effect service from the client Layer and render the result", async () => {
    const environment = await client(greeter((name) => `Hi ${name}`));
    mountIn(Counter, environment, { name: "world" });
    await settle();
    expect(document.querySelector(".counter")?.textContent).toBe("Hi world #0");
  });

  it("run an Effect from an event handler, repeatedly", async () => {
    const environment = await client(greeter((name) => `Hi ${name}`));
    mountIn(Counter, environment, { name: "world" });
    await settle();
    const button = document.querySelector<HTMLButtonElement>(".counter")!;
    button.click();
    await settle();
    button.click();
    await settle();
    expect(document.querySelector(".counter")?.textContent).toBe("Hi world #2");
  });

  it("show the catch branch when the query fails", async () => {
    const environment = await client(
      greeter((name) => {
        throw new Error(`no greeting for ${name}`);
      }),
    );
    mountIn(Counter, environment, { name: "boom" });
    await settle();
    expect(document.querySelector(".counter.error")?.textContent).toBe("no greeting for boom");
  });

  it("abort an in-flight query and release its resource when unmounted", async () => {
    resources.acquired = 0;
    resources.released = 0;
    const environment = await client(greeter((name) => name));
    const unmount = mountIn(Slow, environment, {});
    await settle();
    expect(resources.acquired).toBe(1);
    expect(document.querySelector(".slow")?.textContent).toBe("pending");
    unmount();
    await settle();
    expect(resources.released).toBe(1);
  });

  it("keep concurrent queries isolated: unmounting one leaves the other mounted", async () => {
    resources.acquired = 0;
    resources.released = 0;
    const environment = await client(greeter((name) => `Hi ${name}`));
    const slow = mountIn(Slow, environment, {});
    mountIn(Counter, environment, { name: "still" });
    await settle();
    expect(resources.acquired).toBe(1);
    slow();
    await settle();
    expect(resources.released).toBe(1);
    expect(document.querySelector(".counter")?.textContent).toBe("Hi still #0");
  });

  it("reuse one environment for repeated work without rebuilding its Layer", async () => {
    let built = 0;
    const layer = Layer.effect(
      Greeter,
      Effect.sync(() => {
        built++;
        return { hello: (name: string) => `Hi ${name}` };
      }),
    );
    const environment = await client(layer);
    mountIn(Counter, environment, { name: "a" });
    mountIn(Counter, environment, { name: "b" });
    await settle();
    expect(built).toBe(1);
    expect([...document.querySelectorAll(".counter")].map((node) => node.textContent)).toEqual([
      "Hi a #0",
      "Hi b #0",
    ]);
  });
});
