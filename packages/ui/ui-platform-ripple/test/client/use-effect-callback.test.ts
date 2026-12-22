import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { Layer } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { CallbackIn } from "../fixtures/effect-callback.tsrx";
import { Greeter } from "../fixtures/greeter";

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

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
    const target = document.body.appendChild(document.createElement("div"));
    try {
      unmount = mount(CallbackIn, {
        target,
        props: { environment, onDone: (value: unknown) => answers.push(value) },
      });
      await settle();
      target.querySelector<HTMLButtonElement>(".callback")!.click();
      await settle();
    } finally {
      await environment.dispose();
    }
    expect(answers).toEqual(["Hi Ada"]);
  });
});
