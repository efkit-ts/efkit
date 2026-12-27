import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type {
  Form,
  FormContext,
  FormPointer,
  FormSchema,
  FormValues,
  PointerValue,
} from "@efkit/ui/form";
import type { Store } from "@efkit/ui/store";
import type { Validation } from "effect/ui";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";

/** Follows one field of the active form for a token. */
export class FieldController<
  S extends FormSchema,
  P extends FormPointer<FormValues<S>>,
> extends EfkitController {
  readonly #token: FormContext<S>;
  readonly #path: P;
  #fieldStore: Store<Validation.Field<PointerValue<FormValues<S>, P>>> | undefined;
  #unsubscribeToken: (() => void) | undefined;
  #unsubscribeField: (() => void) | undefined;
  #connected = false;

  constructor(host: LevelHost, token: FormContext<S>, path: P) {
    super(host);
    this.#token = token;
    this.#path = path;
  }

  get value(): Validation.Field<PointerValue<FormValues<S>, P>> {
    const active = this.#token as unknown as Store<Form<S> | undefined>;
    const form = active.get();
    if (!form) {
      throw new Error("FieldController needs a form instance for this token");
    }
    const field = form.field(this.#path) as unknown as Store<
      Validation.Field<PointerValue<FormValues<S>, P>>
    >;
    this.#syncField(field);
    return field.get();
  }

  hostConnected(): void {
    this.#connected = true;
    const active = this.#token as unknown as Store<Form<S> | undefined>;
    this.#unsubscribeToken = active.subscribe(() => {
      this.#syncField();
      this.host.requestUpdate();
    });
    this.#syncField();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribeToken?.();
    this.#unsubscribeToken = undefined;
    this.#unsubscribeField?.();
    this.#unsubscribeField = undefined;
    this.#fieldStore = undefined;
  }

  hostUpdate(): void {
    this.#syncField();
  }

  #syncField(field?: Store<Validation.Field<PointerValue<FormValues<S>, P>>>): void {
    let next = field;
    if (!next) {
      const active = this.#token as unknown as Store<Form<S> | undefined>;
      const form = active.get();
      if (!form) {
        return;
      }
      next = form.field(this.#path) as unknown as Store<
        Validation.Field<PointerValue<FormValues<S>, P>>
      >;
    }
    if (next === this.#fieldStore) {
      return;
    }
    this.#unsubscribeField?.();
    this.#fieldStore = next;
    if (this.#connected) {
      this.#unsubscribeField = next.subscribe(() => {
        this.host.requestUpdate();
      });
    }
  }
}
