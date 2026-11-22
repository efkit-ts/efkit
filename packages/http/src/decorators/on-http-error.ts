import { OnError } from "@effex/events";

export function OnHttpError(status?: number) {
  if (status === undefined) {
    return OnError("http.{status}");
  }
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new TypeError("OnHttpError requires an HTTP status code");
  }
  return OnError(`http.${status}`, "specific");
}
