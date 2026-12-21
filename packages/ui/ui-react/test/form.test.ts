import type { Environment } from "@efkit/ui-platform-react/environment";
import type { Form, FormChecks } from "@efkit/ui-react/form";
import { LevelEnvironment, createClientEnvironment } from "@efkit/ui-platform-react/hydration";
import { Context, Effect, Layer } from "effect";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SignupForm, SignupSchema, FormPage } from "./fixtures/form.tsx";

class Lookup extends Context.Service<
  Lookup,
  { readonly taken: (email: string) => Effect.Effect<boolean> }
>()("test/form/Lookup") {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

function activeForm(): Form<typeof SignupSchema> {
  const form = (SignupForm as unknown as { get(): Form<typeof SignupSchema> | undefined }).get();
  if (!form) {
    throw new Error("Expected an active form");
  }
  return form;
}

let root: Root | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await environment?.dispose();
  environment = undefined;
  document.body.innerHTML = "";
});

function mount(checks?: FormChecks<typeof SignupSchema>, env?: Environment): void {
  const target = document.body.appendChild(document.createElement("div"));
  root = createRoot(target);
  const page = createElement(FormPage, { checks });
  root.render(env ? createElement(LevelEnvironment, { value: env }, page) : page);
}

function setValue(selector: string, value: string): void {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("React form hooks", () => {
  it("publishes one form from useForm and resolves it from useFormContext and useField", async () => {
    mount();
    await settle();
    const form = activeForm();
    expect(form).toBeDefined();
    expect(document.querySelector<HTMLInputElement>(".email")!.value).toBe("");

    setValue(".email", "ada@example.com");
    await settle();
    expect(form.values()).toMatchObject({ email: "ada@example.com" });

    setValue(".email", "");
    await settle();
    expect(form.field("/email").errors()).toEqual(["Email is required"]);
    expect(document.querySelector(".email-error")!.textContent).toBe("Email is required");
  });

  it("runs field checks in the page environment with its services", async () => {
    const created = await createClientEnvironment(
      Layer.succeed(Lookup, {
        taken: (email) => Effect.succeed(email === "taken@example.com"),
      }),
    );
    environment = created;
    const checks: FormChecks<typeof SignupSchema> = {
      "/email": (email) =>
        Effect.gen(function* () {
          const lookup = yield* Lookup;
          return (yield* lookup.taken(String(email))) ? ["Email is already taken"] : [];
        }),
    };
    mount(checks, created);
    await settle();
    setValue(".email", "taken@example.com");
    await settle();
    expect(activeForm().field("/email").errors()).toEqual(["Email is already taken"]);
    expect(document.querySelector(".email-error")!.textContent).toBe("Email is already taken");
  });

  it("works without a page environment for sync form state", async () => {
    mount();
    await settle();
    setValue(".name", "Ada");
    await settle();
    expect(activeForm().values()).toMatchObject({ name: "Ada" });
    expect(document.querySelector<HTMLInputElement>(".name")!.value).toBe("Ada");
  });
  it("maps thrown and rejected checks in the page environment to messages", async () => {
    const created = await createClientEnvironment(Layer.empty);
    environment = created;
    let mode: "throw" | "reject" = "throw";
    const checks: FormChecks<typeof SignupSchema> = {
      "/email": () => {
        if (mode === "throw") {
          throw new Error("Sync boom");
        }
        return Promise.reject(new Error("Async boom"));
      },
    };
    mount(checks, created);
    await settle();
    setValue(".email", "ada@example.com");
    await settle();
    expect(activeForm().field("/email").errors()).toEqual(["Sync boom"]);
    mode = "reject";
    setValue(".email", "grace@example.com");
    await settle();
    expect(activeForm().field("/email").errors()).toEqual(["Async boom"]);
  });
});
