import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { responseHead } from "../src/server/response-head.js";

describe("native buffered response headers", () => {
  it.each([200, 201, 204, 205, 304])("matches Effect's Web conversion for status %s", (status) => {
    const response = HttpServerResponse.text("hello", {
      status,
      statusText: "Custom status",
      headers: { "X-Test": " \tvalue\t ", "set-cookie": "raw=one" },
    }).pipe(
      HttpServerResponse.setCookieUnsafe("second", "two"),
      HttpServerResponse.setCookieUnsafe("third", "three"),
    );
    const web = HttpServerResponse.toWeb(response, { withoutBody: true });
    const native = responseHead(response);
    expect(native.status).toBe(web.status);
    expect(native.statusText).toBe(web.statusText);
    expect(native.cookies).toEqual(web.headers.getSetCookie());
    const expected = new Map<string, string>();
    web.headers.forEach((value, name) => {
      if (name !== "set-cookie" && name !== "content-length" && name !== "transfer-encoding") {
        expected.set(name, value);
      }
    });
    expect(native.headers).toEqual(expected);
    expect(native.total).toBe(
      web.headers.has("content-length") ? Number(web.headers.get("content-length")) : undefined,
    );
  });

  it.each([199, 600, 200.5])("rejects an invalid buffered response status %s", (status) => {
    expect(() => responseHead(HttpServerResponse.empty({ status }))).toThrow(RangeError);
  });

  it("rejects injected headers, invalid status text and malformed content lengths", () => {
    for (const response of [
      HttpServerResponse.empty({ headers: { "x-test": "value\r\nx-injected: yes" } }),
      HttpServerResponse.empty({ statusText: "OK\r\nx-injected: yes" }),
      HttpServerResponse.empty({ status: 200, headers: { "content-length": "invalid" } }),
      HttpServerResponse.empty({
        status: 200,
        headers: { "content-length": "9007199254740992" },
      }),
    ]) {
      expect(() => responseHead(response)).toThrow();
    }
    // CR/LF is covered above; other controls, U+0100 and non-token names are rejected too.
    for (const headers of [
      { "x-test": "a\u0001b" },
      { "x-test": "a\u007fb" },
      { "x-test": "\u0100b" },
      { "x test": "value" },
      { "x:test": "value" },
      { é: "value" },
    ]) {
      expect(() => responseHead(HttpServerResponse.empty({ headers }))).toThrow(TypeError);
    }
  });

  it("accepts the header names and values the HTTP grammar allows", () => {
    const { headers } = responseHead(
      HttpServerResponse.empty({
        headers: {
          "!#$%&'*+-.^_`|~09az": "tab\tvalue",
          "x-high": "é",
          "x-latin1": "\u0080",
          "x-empty": "",
        },
      }),
    );
    expect(headers.get("!#$%&'*+-.^_`|~09az")).toBe("tab\tvalue");
    expect(headers.get("x-high")).toBe("é");
    expect(headers.get("x-latin1")).toBe("\u0080");
    expect(headers.get("x-empty")).toBe("");
  });
});
