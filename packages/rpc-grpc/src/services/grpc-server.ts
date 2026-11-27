import type { ServerCredentials } from "@grpc/grpc-js";
import { Context, Layer } from "effect";

export interface GrpcServerOptions {
  readonly address: string;
  readonly credentials: ServerCredentials;
}

export class GrpcServer extends Context.Service<GrpcServer, GrpcServerOptions>()(
  "effex/grpc/Server",
) {
  static layer(options: GrpcServerOptions) {
    return Layer.succeed(GrpcServer, Object.freeze({ ...options }));
  }
}
