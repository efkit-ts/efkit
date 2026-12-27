import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Form, FormChecks, FormContext, FormSchema, UseFormOptions } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { wrapChecks, type FormCheck } from "./form-checks.js";

/** Creates one form instance for a component, follows its state and cleans up on disconnect. */
export class FormController<S extends FormSchema> extends EfkitController {
  readonly #token: FormContext<S>;
  readonly #options: UseFormOptions<S>;
  readonly #checks: Record<string, FormCheck> = {};
  #form: Form<S> | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;

  constructor(host: LevelHost, token: FormContext<S>, options: UseFormOptions<S>) {
    super(host);
    if (!options || options.initialValues === undefined) {
      throw new Error(
        "A form needs initial values: pass initialValues to FormController or create",
      );
    }
    this.#token = token;
    this.#options = options;
  }

  get form(): Form<S> {
    this.#sync();
    if (!this.#form) {
      this.#form = this.#token.create({
        initialValues: this.#options.initialValues,
        checks: this.#checks as unknown as FormChecks<S>,
      });
      this.#subscribe();
    }
    return this.#form;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
    this.#subscribe();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    wrapChecks(this.#checks, this.#options.checks, this.environment);
  }

  #subscribe(): void {
    if (!this.#connected || this.#unsubscribe || !this.#form) {
      return;
    }
    const form = this.#form;
    this.#unsubscribe = (form as unknown as Store<Form<S>>).subscribe(() => {
      this.host.requestUpdate();
    });
  }
}
