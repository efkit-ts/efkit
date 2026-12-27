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
import { useStore } from "../services/use-store.js";

/** Returns the subscribed derived state of one field from the active form for `token`. */
export function useField<S extends FormSchema, P extends FormPointer<FormValues<S>>>(
  token: FormContext<S>,
  path: P,
): Validation.Field<PointerValue<FormValues<S>, P>> {
  const active = useStore(token as unknown as Store<Form<S> | undefined>);
  if (!active) {
    throw new Error("useField needs useForm to publish an instance for this token");
  }
  return useStore(
    active.field(path) as unknown as Store<Validation.Field<PointerValue<FormValues<S>, P>>>,
  );
}
