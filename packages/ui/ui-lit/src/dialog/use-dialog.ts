import { defineProperty, environmentOf } from "@efkit/ui-platform-lit/controllers";
import { DialogService, dialogOf } from "@efkit/ui/dialog";

/** A property decorator that resolves the page's dialog service from the Effect environment. */
export function useDialog() {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      return () => environmentOf(host)?.resolve(DialogService) ?? dialogOf();
    });
  };
}
