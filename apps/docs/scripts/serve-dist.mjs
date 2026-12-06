import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";

const types = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export async function serveDist(directory) {
  const root = resolve(directory);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    let path = resolve(root, `.${decodeURIComponent(url.pathname)}`);
    if (!path.startsWith(`${root}/`) && path !== root) {
      response.writeHead(400).end();
      return;
    }
    if (url.pathname.endsWith("/")) {
      path = join(path, "index.html");
    }
    try {
      const body = await readFile(path);
      response.writeHead(200, {
        "content-type": types[extname(path)] ?? "application/octet-stream",
      });
      response.end(body);
    } catch (error) {
      if (error.code === "ENOENT") {
        response.writeHead(404).end();
      } else {
        console.error(error);
        response.writeHead(500).end();
      }
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing HTTP address");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      server.close();
      await once(server, "close");
    },
  };
}
