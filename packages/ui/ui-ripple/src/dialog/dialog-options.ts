import type { DialogOptions } from "@efkit/ui/dialog";

/** The dialog options a component sets, with undefined fields left to the defaults. */
export function dialogOptions(
  title: string | undefined,
  submitLabel: string | undefined,
  cancelLabel: string | undefined,
): DialogOptions {
  return {
    ...(title !== undefined && { title }),
    ...(submitLabel !== undefined && { submitLabel }),
    ...(cancelLabel !== undefined && { cancelLabel }),
  };
}
