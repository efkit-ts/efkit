import type { Environment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { createStore } from "@efkit/ui/store";
import { Context, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";
import { createForm, type Form } from "../src/form.js";
import { useField } from "../src/form/use-field.js";
import { useFormContext } from "../src/form/use-form-context.js";
import { useForm } from "../src/form/use-form.js";
import { useService } from "../src/services/use-service.js";
import { useStore } from "../src/services/use-store.js";

class Label extends Context.Service<Label, string>()("test/lit/Label") {}

describe("Lit UI hooks", () => {
  it("reads a store and follows its changes through a Lit controller", () => {
    const store = createStore(0);
    const schedule = vi.fn();
    const host = hookRuntime.createHost("store", schedule, false);
    expect(hookRuntime.run(host, () => useStore(store))).toBe(0);
    hookRuntime.commit(host);
    store.set(2);
    expect(schedule).toHaveBeenCalledOnce();
    expect(hookRuntime.run(host, () => useStore(store))).toBe(2);
    hookRuntime.cleanup(host);
    store.set(3);
    expect(schedule).toHaveBeenCalledOnce();
  });

  it("resolves a service from the page environment", () => {
    const environment = {
      run: (work: () => unknown) => Promise.resolve(work()),
      resolve: (token: Context.Key<unknown, unknown>) => (token === Label ? "product" : undefined),
    } as unknown as Environment;
    const host = hookRuntime.createHost("service", () => {}, false);
    host.environment = environment;
    expect(hookRuntime.run(host, () => useService(Label))).toBe("product");
  });
});

const SignupSchema = Schema.Struct({
  email: Schema.String,
  name: Schema.String,
});
const SignupForm = createForm(SignupSchema, { mode: "onChange" });

describe("Lit form hooks", () => {
  it("creates one form, follows its store and resolves fields from the active form", () => {
    const schedule = vi.fn();
    const host = hookRuntime.createHost("form", schedule, false);
    let form: Form<typeof SignupSchema> | undefined;
    const render = () => {
      form = hookRuntime.run(host, () => {
        const created = useForm(SignupForm, { initialValues: { email: "", name: "" } });
        useFormContext(SignupForm);
        useField(SignupForm, "/email");
        return created;
      });
      return form;
    };
    const first = render();
    expect(first).toBeDefined();
    hookRuntime.commit(host);
    expect(render()).toBe(first);
    first!.setValue("/email", "ada@example.com");
    expect(schedule).toHaveBeenCalled();
    expect(render()!.values()).toMatchObject({ email: "ada@example.com" });
    hookRuntime.cleanup(host);
    schedule.mockClear();
    first!.setValue("/email", "grace@example.com");
    expect(schedule).not.toHaveBeenCalled();
  });
});
