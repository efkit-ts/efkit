import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Form, FormContext, FormContextOptions, FormSchema, FormScope } from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";

/** Follows the active form's scope for a token. */
export class FormContextController<S extends FormSchema> extends EfkitController {
  readonly #token: FormContext<S>;
  readonly #options: FormContextOptions<S> | (() => FormContextOptions<S>) | undefined;
  #scopeStore: Store<FormScope<S>> | undefined;
  #unsubscribeToken: (() => void) | undefined;
  #unsubscribeScope: (() => void) | undefined;
  #connected = false;

  constructor(
    host: LevelHost,
    token: FormContext<S>,
    options?: FormContextOptions<S> | (() => FormContextOptions<S>),
  ) {
    super(host);
    this.#token = token;
    this.#options = options;
  }

  get value(): FormScope<S> {
    const active = this.#token as unknown as Store<Form<S> | undefined>;
    const form = active.get();
    if (!form) {
      throw new Error("FormContextController needs a form instance for this token");
    }
    const scope = (
      form as unknown as { scope(options?: FormContextOptions<S>): FormScope<S> }
    ).scope(this.#currentOptions());
    const store = scope as unknown as Store<FormScope<S>>;
    this.#syncScope(store);
    return scope;
  }

  hostConnected(): void {
    this.#connected = true;
    const active = this.#token as unknown as Store<Form<S> | undefined>;
    this.#unsubscribeToken = active.subscribe(() => {
      this.#syncScope();
      this.host.requestUpdate();
    });
    this.#syncScope();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribeToken?.();
    this.#unsubscribeToken = undefined;
    this.#unsubscribeScope?.();
    this.#unsubscribeScope = undefined;
    this.#scopeStore = undefined;
  }

  hostUpdate(): void {
    this.#syncScope();
  }

  #currentOptions(): FormContextOptions<S> | undefined {
    return typeof this.#options === "function" ? this.#options() : this.#options;
  }

  #syncScope(scope?: Store<FormScope<S>>): void {
    let next = scope;
    if (!next) {
      const active = this.#token as unknown as Store<Form<S> | undefined>;
      const form = active.get();
      if (!form) {
        return;
      }
      const value = (
        form as unknown as { scope(options?: FormContextOptions<S>): FormScope<S> }
      ).scope(this.#currentOptions());
      next = value as unknown as Store<FormScope<S>>;
    }
    if (next === this.#scopeStore) {
      return;
    }
    this.#unsubscribeScope?.();
    this.#scopeStore = next;
    if (this.#connected) {
      this.#unsubscribeScope = next.subscribe(() => {
        this.host.requestUpdate();
      });
    }
  }
}
