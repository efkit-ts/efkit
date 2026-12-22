import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import type { Form, FormChecks } from "@efkit/ui-ripple/form";
import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { Context, Effect, Layer } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { SignupSchema } from "./fixtures/form-schema.js";
import { SignupForm } from "./fixtures/form-token.js";
import { FormPage, FormPageIn } from "./fixtures/form.tsrx";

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

let unmount: (() => void) | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
afterEach(async () => {
  unmount?.();
  unmount = undefined;
  await environment?.dispose();
  environment = undefined;
  document.body.innerHTML = "";
});

function mountPage(
  component: typeof FormPage = FormPage,
  props: Record<string, unknown> = {},
): void {
  const target = document.body.appendChild(document.createElement("div"));
  unmount = mount(component, { target, props });
}

function setValue(selector: string, value: string): void {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Ripple form hooks", () => {
  it("publishes one form from useForm and resolves it from useFormContext and useField", async () => {
    mountPage();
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
    mountPage(FormPageIn, { environment: created, checks });
    await settle();
    setValue(".email", "taken@example.com");
    await settle();
    expect(activeForm().field("/email").errors()).toEqual(["Email is already taken"]);
    expect(document.querySelector(".email-error")!.textContent).toBe("Email is already taken");
  });

  it("works without a page environment for sync form state", async () => {
    mountPage();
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
    mountPage(FormPageIn, { environment: created, checks });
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
