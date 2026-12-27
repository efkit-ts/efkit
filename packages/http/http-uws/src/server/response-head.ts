import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Cookies from "effect/http/Cookies";

// RFC 9110 field-name and field-value rules, matching node:http's validators.
const tokenPattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const invalidValuePattern = /[^\t \x21-\x7e\x80-\xff]/;

function validateHeaderName(name: string): void {
  if (!tokenPattern.test(name)) {
    throw new TypeError(`Header name must be a valid HTTP token ["${name}"]`, {
      cause: Object.assign(new Error("Invalid header name"), { code: "ERR_INVALID_HTTP_TOKEN" }),
    });
  }
}

function validateHeaderValue(name: string, value: string): void {
  if (invalidValuePattern.test(value)) {
    throw new TypeError(`Invalid character in header content ["${name}"]`, {
      cause: Object.assign(new Error("Invalid header value"), { code: "ERR_INVALID_CHAR" }),
    });
  }
}

function isHeaderWhitespace(char: string): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function trimHeaderWhitespace(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isHeaderWhitespace(value[start]!)) {
    start += 1;
  }
  while (end > start && isHeaderWhitespace(value[end - 1]!)) {
    end -= 1;
  }
  return value.slice(start, end);
}

export function responseHead(response: HttpServerResponse.HttpServerResponse) {
  const { status } = response;
  if (!Number.isInteger(status) || status < 200 || status > 599) {
    throw new RangeError(`Invalid response status: ${status}`);
  }
  const statusText = response.statusText ?? "";
  validateHeaderValue("statusText", statusText);
  const headers = new Map<string, string>();
  const cookies: string[] = [];
  const add = (name: string, value: string) => {
    validateHeaderName(name);
    const text = trimHeaderWhitespace(value);
    validateHeaderValue(name, text);
    const key = name.toLowerCase();
    if (key === "set-cookie") {
      cookies.push(text);
    } else {
      const previous = headers.get(key);
      headers.set(key, previous === undefined ? text : `${previous}, ${text}`);
    }
  };
  for (const [name, value] of Object.entries(response.headers)) {
    add(name, value);
  }
  for (const cookie of Cookies.toSetCookieHeaders(response.cookies)) {
    add("set-cookie", cookie);
  }
  if (status === 204 || status === 205) {
    headers.delete("content-length");
  }
  const length = headers.get("content-length");
  const total = length === undefined ? undefined : Number(length);
  if (length !== undefined && (!/^\d+$/.test(length) || !Number.isSafeInteger(total))) {
    throw new Error(`Invalid response content-length: ${length}`);
  }
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  return { status, statusText, headers, cookies, total };
}
