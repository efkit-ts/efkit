import type { DialogProps } from "@efkit/ui/dialog";

/** The application's own dialog: the message, and its two buttons. */
export function Ask({
  message,
  submitLabel,
  cancelLabel,
  onSubmit,
  onCancel,
}: Readonly<DialogProps>) {
  return (
    <div className="ask">
      <p>{message}</p>
      <button className="ask-yes" onClick={() => onSubmit()}>
        {submitLabel}
      </button>
      <button className="ask-no" onClick={onCancel}>
        {cancelLabel}
      </button>
    </div>
  );
}
