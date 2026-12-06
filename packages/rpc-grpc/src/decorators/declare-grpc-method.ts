import { On } from "@efkit/events";
import type { GrpcMethod } from "../types/grpc.js";

/** The `<package>:<service>.<rpc>` event a valid method declares. */
export function declareGrpcMethod(method: GrpcMethod) {
  // A service without a package keeps `<service>.<rpc>`.
  const separator = method.service.lastIndexOf(".");
  const pkg = separator === -1 ? "" : `${method.service.slice(0, separator)}:`;
  const svc = separator === -1 ? method.service : method.service.slice(separator + 1);
  return On(`${pkg}${svc}.${method.rpc}`);
}
