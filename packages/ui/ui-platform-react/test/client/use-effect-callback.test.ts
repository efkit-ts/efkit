import { createClientEnvironment, useEffectCallback } from "@efkit/ui-platform-react/hydration";
import { Context, Layer } from "effect";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { mount, settle, target } from "./support";

class Greeter extends Context.Service<Greeter, { readonly hello: (name: string) => string }>()(
  "test/useEffectCallback/Greeter",
) {}

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
});

describe("useEffectCallback", () => {
  it("runs the work locally in the page environment with its services", async () => {
    const environment = await createClientEnvironment(
      Layer.succeed(Greeter, { hello: (name) => `Hi ${name}` }),
    );
    const answers: unknown[] = [];
    function Run() {
      const call = useEffectCallback(function* (name: string) {
        const greeter = yield* Greeter;
        return greeter.hello(name);
      });
      return createElement(
        "button",
        { className: "run", onClick: () => void call("Ada").then((value) => answers.push(value)) },
        "run",
      );
    }
    try {
      const element = target();
      unmount = mount(Run, environment, element);
      await settle();
      element.querySelector<HTMLButtonElement>(".run")!.click();
      await settle();
    } finally {
      await environment.dispose();
    }
    expect(answers).toEqual(["Hi Ada"]);
  });
});
