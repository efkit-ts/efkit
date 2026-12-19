import { describe, expect, it } from "vitest";
import { withHeadScript } from "../../src/lib/head-script.js";

const encoder = new TextEncoder();

/** A stream that writes each string as one chunk. */
const streamOf = (chunks: readonly string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

const text = (body: ReadableStream<Uint8Array>) => new Response(body).text();

describe("a script placed before the end of the head", () => {
  it("lands once, right before `</head>`, whatever chunk it arrives in", async () => {
    const script = "<script>payload</script>";
    for (const chunks of [
      ["<html><head><title>t</title></head><body>hi</body></html>"],
      ["<html><head><tit", "le>t</ti", "tle></he", "ad><body>hi</body></html>"],
      ["<html><head></head>", "<body>hi</body></html>"],
    ]) {
      const html = await text(withHeadScript(streamOf(chunks), script));
      expect(html.split(script)).toHaveLength(2);
      expect(html).toContain(`${script}</head>`);
    }
  });

  it("writes a document that never ends its head as it came", async () => {
    const html = await text(
      withHeadScript(streamOf(["<html><head><title>t"]), "<script>p</script>"),
    );
    expect(html).toBe("<html><head><title>t<script>p</script>");
  });
});
