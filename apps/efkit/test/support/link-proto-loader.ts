import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const installed = fileURLToPath(new URL("../../node_modules/@grpc/proto-loader", import.meta.url));

export async function linkProtoLoader(project: string): Promise<void> {
  const scope = join(project, "node_modules/@grpc");
  await mkdir(scope, { recursive: true });
  await symlink(installed, join(scope, "proto-loader"));
}
