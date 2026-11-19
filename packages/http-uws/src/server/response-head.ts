import { validateHeaderName, validateHeaderValue } from "node:http";
import { Cookies } from "effect/http";
import type { HttpServerResponse } from "effect/http";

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
    const text = value.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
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
