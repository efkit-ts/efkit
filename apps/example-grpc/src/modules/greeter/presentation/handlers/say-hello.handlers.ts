import type { GrpcEventContext, GrpcEventHandler } from "@effex/rpc-grpc";
import { Unary, defineMessage } from "@effex/rpc-grpc";
import { Payload, Response } from "@effex/schema/grpc";

const HelloRequest = defineMessage({
  name: "HelloRequest",
  fields: { name: { number: 1, type: "string" } },
});

const HelloReply = defineMessage({
  name: "HelloReply",
  fields: { greeting: { number: 1, type: "string" } },
});

@Unary({ service: "greeter.v1.Greeter", rpc: "SayHello", doc: "Return a greeting." })
@Payload(HelloRequest)
@Response(HelloReply)
export class SayHelloHandler implements GrpcEventHandler<typeof HelloRequest, typeof HelloReply> {
  handle(context: GrpcEventContext<typeof HelloRequest>) {
    return { greeting: `Hello, ${context.payload.data.name}!` };
  }
}
