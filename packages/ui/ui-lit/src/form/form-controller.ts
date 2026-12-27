import type { HookContext, HookHost } from "@efkit/ui-platform-lit/hooks";
import type { Form, FormChecks, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import type { ReactiveController } from "lit";
import { wrapChecks, type FormCheck } from "./form-checks.js";

/** Creates a component's form instance once, keeps its checks current and subscribes to its state. */
export class FormController<S extends FormSchema> implements ReactiveController {
  readonly #host: HookHost;
  readonly #context: HookContext;
  readonly #checks: Record<string, FormCheck> = {};
  #token: FormContext<S> | undefined;
  #form: Form<S> | undefined;
  #connected = false;
  #unsubscribe: (() => void) | undefined;

  constructor(host: HookHost, context: HookContext) {
    this.#host = host;
    this.#context = context;
  }

  configure(token: FormContext<S>, options: UseFormOptions<S>): Form<S> {
    const environment = this.#context.getLevel().environment;
    wrapChecks(this.#checks, options?.checks, environment);
    if (!options || options.initialValues === undefined) {
      throw new Error("A form needs initial values: pass initialValues to useForm or create");
    }
    if (!this.#form || this.#token !== token) {
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
      this.#token = token;
      this.#form = token.create({
        initialValues: options.initialValues,
        checks: this.#checks as unknown as FormChecks<S>,
      });
      this.#subscribe();
    }
    return this.#form;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#subscribe();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  #subscribe(): void {
    if (!this.#connected || this.#unsubscribe || !this.#form) {
      return;
    }
    const form = this.#form;
    this.#unsubscribe = (form as unknown as Store<Form<S>>).subscribe(() => {
      this.#host.requestUpdate();
    });
  }
}
