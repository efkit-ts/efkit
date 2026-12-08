import { InvalidInput } from "../errors/invalid-input.js";

export function queryParams(url: string, splitSort: boolean): URLSearchParams {
  const start = url.indexOf("?");
  const query = start < 0 ? "" : (url.slice(start + 1).split("#", 1)[0] ?? "");
  if (query.length > 8192) {
    throw new InvalidInput("Query too long");
  }
  const params = new URLSearchParams();
  const entries = query === "" ? [] : query.split("&");
  if (entries.length > 100) {
    throw new InvalidInput("Too many query parameters");
  }
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    let key: string;
    let value: string;
    try {
      key = decodeURIComponent(
        (separator < 0 ? entry : entry.slice(0, separator)).replaceAll("+", " "),
      );
      value = decodeURIComponent(
        (separator < 0 ? "" : entry.slice(separator + 1)).replaceAll("+", " "),
      );
    } catch (error) {
      throw new InvalidInput(error);
    }
    if (key.includes(".") || !/^[^[\]]+(?:\[[^[\]]*\]){0,8}$/.test(key)) {
      throw new InvalidInput("Invalid query key");
    }
    if (splitSort && key.startsWith("page[")) {
      key = `paging${key.slice(4)}`;
    }
    if (splitSort && key === "sort") {
      for (const field of value.split(",")) {
        params.append("sort[]", field);
      }
    } else {
      params.append(key, value);
    }
  }
  return params;
}
