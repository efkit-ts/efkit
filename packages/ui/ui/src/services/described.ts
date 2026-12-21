import type { AskedDialog, DialogOptions, PromptOptions } from "../types/dialog.js";

/** What the dialog a call asks says: over what the application set for every dialog, beside the labels' defaults. */
export function described(
  kind: AskedDialog["kind"],
  message: string,
  options: PromptOptions,
  defaults?: DialogOptions,
): AskedDialog {
  const settings = { ...defaults, ...options };
  const text = {
    kind,
    message,
    ...(settings.title !== undefined && { title: settings.title }),
    submitLabel: settings.submitLabel ?? "OK",
  };
  if (kind === "alert") {
    return text;
  }
  return {
    ...text,
    cancelLabel: settings.cancelLabel ?? "Cancel",
    ...(kind === "prompt" &&
      settings.defaultText !== undefined && { defaultText: settings.defaultText }),
  };
}
