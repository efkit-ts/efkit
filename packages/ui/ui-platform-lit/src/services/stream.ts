import { html as litHtml, type TemplateResult } from "lit";

const strings = Object.assign(["<efkit-stream .promise=", " .fallback=", "></efkit-stream>"], {
  raw: ["<efkit-stream .promise=", " .fallback=", "></efkit-stream>"],
}) as unknown as TemplateStringsArray;

/**
 * A streaming boundary: the fallback renders in the shell, and the resolved value renders when
 * `promise` settles. On the server the custom element renderer emits both; in the browser the
 * element replaces the fallback with the resolved template.
 */
export function stream(promise: Promise<unknown>, fallback: unknown): TemplateResult {
  return litHtml(strings, promise, fallback);
}
