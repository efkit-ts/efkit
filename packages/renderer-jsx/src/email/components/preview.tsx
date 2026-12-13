import { escapeHtml } from "@kitajs/html";
import { clsx } from "clsx";

export interface PreviewProps extends Omit<JSX.HtmlTag, "children"> {
  readonly children: string | readonly string[];
  /** Whether to repeat the text in a `<title>` element. The default is `true`. */
  readonly useTitleTag?: boolean | undefined;
}

const maxLength = 200;
// Spam filters read these as preview padding, but count the direction marks as hidden text.
const padding = "\xa0\u200C\u200B\u200D\uFEFF";

/** The text a mail client shows beside the subject. Place it first inside `<Body>`. */
export function Preview({
  children,
  useTitleTag = true,
  class: className,
  ...props
}: PreviewProps) {
  const text = [children].flat().join("").slice(0, maxLength);
  return (
    <>
      {useTitleTag ? <title>{escapeHtml(text)}</title> : null}
      <div
        {...props}
        attrs={{ "data-skip-in-text": "true" }}
        class={clsx("efkit-preview", className)}
      >
        {escapeHtml(text)}
        {text.length < maxLength ? <div>{padding.repeat(maxLength - text.length)}</div> : null}
      </div>
    </>
  );
}
