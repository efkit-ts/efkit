const encoder = new TextEncoder();
const headEnd = encoder.encode("</head>");

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  const limit = haystack.length - needle.length;
  outer: for (let index = 0; index <= limit; index += 1) {
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        continue outer;
      }
    }
    return index;
  }
  return -1;
}

/**
 * Writes a document as a runtime streams it, with a script placed before the end of its head.
 * Past the head, the bytes pass through as they came.
 */
export function withHeadScript(
  source: ReadableStream<Uint8Array>,
  script: string,
): ReadableStream<Uint8Array> {
  const scriptBytes = encoder.encode(script);
  const reader = source.getReader();
  let head = new Uint8Array(0);
  let injected = false;
  let done = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (done) {
        controller.close();
        return;
      }
      for (;;) {
        const next = await reader.read();
        if (next.done) {
          done = true;
          if (!injected) {
            const output = new Uint8Array(head.length + scriptBytes.length);
            output.set(head, 0);
            output.set(scriptBytes, head.length);
            controller.enqueue(output);
          }
          controller.close();
          return;
        }
        if (injected) {
          controller.enqueue(next.value);
          return;
        }
        const chunk = next.value;
        const combined = new Uint8Array(head.length + chunk.length);
        combined.set(head, 0);
        combined.set(chunk, head.length);
        head = combined;
        const end = indexOfBytes(head, headEnd);
        if (end === -1) {
          continue;
        }
        const output = new Uint8Array(head.length + scriptBytes.length);
        output.set(head.subarray(0, end), 0);
        output.set(scriptBytes, end);
        output.set(head.subarray(end), end + scriptBytes.length);
        controller.enqueue(output);
        head = new Uint8Array(0);
        injected = true;
        return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
