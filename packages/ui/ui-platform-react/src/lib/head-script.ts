/**
 * Writes a document as a runtime streams it, with a script placed before the end of its head.
 * Past the head, the bytes pass through as they came.
 */
export function withHeadScript(
  source: ReadableStream<Uint8Array>,
  script: string,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let head = "";
  let closed = false;
  return source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (closed) {
          controller.enqueue(chunk);
          return;
        }
        head += decoder.decode(chunk, { stream: true });
        const end = head.indexOf("</head>");
        if (end === -1) {
          return;
        }
        controller.enqueue(encoder.encode(head.slice(0, end) + script + head.slice(end)));
        head = "";
        closed = true;
      },
      flush(controller) {
        if (!closed) {
          // A document whose head never closes, as a runtime that renders none: the script follows what came.
          controller.enqueue(encoder.encode(head + script + decoder.decode()));
        }
      },
    }),
  );
}
