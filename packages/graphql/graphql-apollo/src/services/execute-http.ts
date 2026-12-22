import type { ApolloServer } from "@apollo/server";
import { HeaderMap } from "@apollo/server";

const bodyLimit = 1_048_576;

async function readJson(request: Request): Promise<unknown> {
  if (
    !request.body ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")
  ) {
    return undefined;
  }
  const encoding = (request.headers.get("content-encoding") ?? "identity").toLowerCase().trim();
  if (
    encoding !== "identity" &&
    encoding !== "gzip" &&
    encoding !== "deflate" &&
    encoding !== "br"
  ) {
    return new Response("Unsupported content encoding", { status: 415 });
  }
  const length = request.headers.get("content-length");
  if (
    encoding === "identity" &&
    length !== null &&
    (!/^\d+$/.test(length) || Number(length) > bodyLimit)
  ) {
    return new Response("Request body too large", { status: 413 });
  }
  let body = request.body;
  // Runtimes report corrupt data with different error codes, so a read failure that did not come
  // from the request body is a decompression failure.
  let sourceError: unknown;
  if (encoding !== "identity") {
    const source = request.body.getReader();
    body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        try {
          const { done, value } = await source.read();
          if (done) {
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          sourceError = error;
          throw error;
        }
      },
      cancel: (reason) => source.cancel(reason),
    }).pipeThrough(
      // Node and Bun accept "brotli", but the DOM CompressionFormat type omits it.
      new DecompressionStream(encoding === "br" ? ("brotli" as CompressionFormat) : encoding),
    );
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      if (bytes > bodyLimit) {
        await reader.cancel();
        return new Response("Request body too large", { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    if (encoding !== "identity" && error !== sourceError) {
      return new Response("Invalid compressed body", { status: 400 });
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch (error) {
    if (error instanceof SyntaxError) {
      return new Response("Invalid JSON", { status: 400 });
    }
    throw error;
  }
}

export async function executeHttp(
  apollo: ApolloServer<{ signal: AbortSignal }>,
  request: Request,
): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) {
    return body;
  }
  const headers = new HeaderMap();
  request.headers.forEach((value, key) => headers.set(key, value));
  const result = await apollo.executeHTTPGraphQLRequest({
    httpGraphQLRequest: {
      method: request.method,
      headers,
      search: new URL(request.url).search,
      body,
    },
    context: async () => ({ signal: request.signal }),
  });
  const responseHeaders = new Headers();
  for (const [key, value] of result.headers) {
    responseHeaders.set(key, value);
  }
  if (result.body.kind === "complete") {
    return new Response(result.body.string, {
      status: result.status ?? 200,
      headers: responseHeaders,
    });
  }
  const iterator = result.body.asyncIterator[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(next.value));
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
  return new Response(stream, { status: result.status ?? 200, headers: responseHeaders });
}
