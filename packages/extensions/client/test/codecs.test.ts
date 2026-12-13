import { JsonMessageCodec } from "@efkit/utils";
import { describe, expect, it } from "vitest";
import { JsonMessageCodec as ClientJsonMessageCodec } from "../src/index.js";

describe("JSON message decoding", () => {
  it("is re-exported by the client facade", () => {
    expect(ClientJsonMessageCodec).toBe(JsonMessageCodec);
  });

  it("isolates UTF-8 decoding between records, including after malformed bytes", () => {
    const encoder = new TextEncoder();
    expect(() => JsonMessageCodec.decode(new Uint8Array([0x22, 0xc3]))).toThrow(TypeError);
    expect(JsonMessageCodec.decode(encoder.encode('"\u00e9"'))).toBe("\u00e9");
    expect(() => JsonMessageCodec.decode(new Uint8Array([0xa9, 0x22]))).toThrow(TypeError);
    expect(
      JsonMessageCodec.decode(new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode('{"id":42}')])),
    ).toEqual({ id: 42 });
    expect(JsonMessageCodec.decode(encoder.encode('{"id":43}'))).toEqual({ id: 43 });
  });
});
