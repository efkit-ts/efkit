import type { DialogProps } from "@efkit/ui/dialog";
import { useEffect } from "react";

/**
 * The default dialog view: it renders nothing and uses the browser's own alert, confirm and
 * prompt, ending the call with the browser's answer.
 */
export function NativeDialog({
  kind,
  message,
  defaultText,
  onSubmit,
  onCancel,
}: Readonly<DialogProps>) {
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (kind === "alert") {
      window.alert(message);
      onSubmit();
    } else if (kind === "confirm") {
      if (window.confirm(message)) {
        onSubmit();
      } else {
        onCancel();
      }
    } else {
      const value = window.prompt(message, defaultText);
      if (value !== null) {
        onSubmit(value);
      } else {
        onCancel();
      }
    }
  }, [kind, message, defaultText, onSubmit, onCancel]);
  return null;
}
