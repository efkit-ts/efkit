import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync(process.env.MOCK_DOCS_FIXTURE, "utf8"));
globalThis.fetch = async (input) => {
  const url = new URL(input);
  if (url.hostname === "api.github.com") {
    return new Response(JSON.stringify(fixture.releases), { status: 200 });
  }
  const bytes = fixture.assets[url.pathname];
  return bytes
    ? new Response(Buffer.from(bytes, "base64"), { status: 200 })
    : new Response(null, { status: 404 });
};
