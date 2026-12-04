import type { ModuleClass } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { grpcProtoGenerator } from "../src/generators/grpc-proto.js";

export function protoFilesFromGraph(root: ModuleClass) {
  const graph = inspectModuleGraph(root, metadata.fork());
  const files = grpcProtoGenerator.generate(graph, undefined);
  if (files.length === 0) {
    throw new Error(`${root.name} has no gRPC handlers`);
  }
  return files.map((file) => {
    if (file.kind !== "text") {
      throw new Error("Expected protobuf text");
    }
    return { name: file.path, content: file.content };
  });
}
