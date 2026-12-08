export function readSse(response: Response) {
  if (!response.body) {
    throw new Error("Expected an SSE body");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    cancel: () => reader.cancel(),
    next: async (): Promise<{ event: string; data: unknown } | undefined> => {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end === -1) {
          const chunk = await reader.read();
          if (chunk.done) {
            if (buffer) {
              throw new Error("Incomplete SSE frame");
            }
            return undefined;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
          continue;
        }
        const lines = buffer.slice(0, end).split("\n");
        buffer = buffer.slice(end + 2);
        const event = lines
          .find((line) => line.startsWith("event:"))
          ?.slice(6)
          .trim();
        if (!event) {
          continue;
        } // Yoga also writes comment pings.
        const text = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        return { event, data: text ? (JSON.parse(text) as unknown) : undefined };
      }
    },
  };
}
