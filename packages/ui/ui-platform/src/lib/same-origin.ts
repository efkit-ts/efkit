/**
 * A server call is a same-origin POST, as a form submission is: a cross-site origin, or a request
 * a browser marks cross-site, is refused before any function runs.
 */
export function sameOrigin(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (origin === null) {
    return true;
  }
  if (origin === "null") {
    return false;
  }
  const expected = new URL(request.url);
  let given: URL;
  try {
    given = new URL(origin);
  } catch {
    return false;
  }
  // A TLS-terminating proxy shows the server http: where the browser used https:.
  const scheme = expected.protocol === "http:" && given.protocol === "https:";
  return given.host === expected.host && (given.protocol === expected.protocol || scheme);
}
