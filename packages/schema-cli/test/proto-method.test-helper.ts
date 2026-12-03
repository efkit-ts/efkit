import type { MethodDefinition, ServiceDefinition } from "@grpc/proto-loader";
import { loadSync } from "@grpc/proto-loader";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// proto-loader reads `.proto` files only, so the generated text goes to a test-owned directory.
export function protoMethod(
  files: { name: string; content: string }[],
  service: string,
  rpc: string,
): MethodDefinition<object, object> {
  const directory = mkdtempSync(join(tmpdir(), "effex-proto-"));
  try {
    const paths = files.map(({ name, content }) => {
      const path = join(directory, name);
      writeFileSync(path, content);
      return path;
    });
    const definitions = loadSync(paths, { keepCase: true, defaults: true });
    const method = (definitions[service] as ServiceDefinition | undefined)?.[rpc];
    if (!method) {
      throw new Error(`Generated proto declares no ${service}.${rpc} method`);
    }
    return method;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
