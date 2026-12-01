import type { GrpcClientMethods, GrpcClientService } from "../types/grpc.js";

const identifier = /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)*$/;

/** Declares a service for `grpcClient`. The client's method types are inferred from `methods`. */
export function grpcService<const Methods extends GrpcClientMethods>(
  name: string,
  methods: Methods,
): GrpcClientService<Methods> {
  if (!identifier.test(name)) {
    throw new TypeError(`gRPC service name must look like package.Service, got "${name}"`);
  }
  for (const method of Object.keys(methods)) {
    if (!/^[A-Za-z_]\w*$/.test(method)) {
      throw new TypeError(`gRPC method name must be an identifier, got "${method}"`);
    }
  }
  return { name, methods };
}
