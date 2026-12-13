// Original file: test/greeter.proto

import type * as grpc from '@grpc/grpc-js'
import type { MethodDefinition } from '@grpc/proto-loader'
import type { CountReply as _greeter_v1_CountReply, CountReply__Output as _greeter_v1_CountReply__Output } from '../../greeter/v1/CountReply';
import type { CountRequest as _greeter_v1_CountRequest, CountRequest__Output as _greeter_v1_CountRequest__Output } from '../../greeter/v1/CountRequest';
import type { HelloReply as _greeter_v1_HelloReply, HelloReply__Output as _greeter_v1_HelloReply__Output } from '../../greeter/v1/HelloReply';
import type { HelloRequest as _greeter_v1_HelloRequest, HelloRequest__Output as _greeter_v1_HelloRequest__Output } from '../../greeter/v1/HelloRequest';

export interface GreeterClient extends grpc.Client {
  Count(argument: _greeter_v1_CountRequest, metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  Count(argument: _greeter_v1_CountRequest, metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  Count(argument: _greeter_v1_CountRequest, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  Count(argument: _greeter_v1_CountRequest, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  count(argument: _greeter_v1_CountRequest, metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  count(argument: _greeter_v1_CountRequest, metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  count(argument: _greeter_v1_CountRequest, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  count(argument: _greeter_v1_CountRequest, callback: grpc.requestCallback<_greeter_v1_CountReply__Output>): grpc.ClientUnaryCall;
  
  SayHello(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  SayHello(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  SayHello(argument: _greeter_v1_HelloRequest, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  SayHello(argument: _greeter_v1_HelloRequest, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  sayHello(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  sayHello(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  sayHello(argument: _greeter_v1_HelloRequest, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  sayHello(argument: _greeter_v1_HelloRequest, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientUnaryCall;
  
  Upload(metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  Upload(metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  Upload(options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  Upload(callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  upload(metadata: grpc.Metadata, options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  upload(metadata: grpc.Metadata, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  upload(options: grpc.CallOptions, callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  upload(callback: grpc.requestCallback<_greeter_v1_HelloReply__Output>): grpc.ClientWritableStream<_greeter_v1_HelloRequest>;
  
  Watch(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, options?: grpc.CallOptions): grpc.ClientReadableStream<_greeter_v1_HelloReply__Output>;
  Watch(argument: _greeter_v1_HelloRequest, options?: grpc.CallOptions): grpc.ClientReadableStream<_greeter_v1_HelloReply__Output>;
  watch(argument: _greeter_v1_HelloRequest, metadata: grpc.Metadata, options?: grpc.CallOptions): grpc.ClientReadableStream<_greeter_v1_HelloReply__Output>;
  watch(argument: _greeter_v1_HelloRequest, options?: grpc.CallOptions): grpc.ClientReadableStream<_greeter_v1_HelloReply__Output>;
  
}

export interface GreeterHandlers extends grpc.UntypedServiceImplementation {
  Count: grpc.handleUnaryCall<_greeter_v1_CountRequest__Output, _greeter_v1_CountReply>;
  
  SayHello: grpc.handleUnaryCall<_greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply>;
  
  Upload: grpc.handleClientStreamingCall<_greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply>;
  
  Watch: grpc.handleServerStreamingCall<_greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply>;
  
}

export interface GreeterDefinition extends grpc.ServiceDefinition {
  Count: MethodDefinition<_greeter_v1_CountRequest, _greeter_v1_CountReply, _greeter_v1_CountRequest__Output, _greeter_v1_CountReply__Output>
  SayHello: MethodDefinition<_greeter_v1_HelloRequest, _greeter_v1_HelloReply, _greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply__Output>
  Upload: MethodDefinition<_greeter_v1_HelloRequest, _greeter_v1_HelloReply, _greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply__Output>
  Watch: MethodDefinition<_greeter_v1_HelloRequest, _greeter_v1_HelloReply, _greeter_v1_HelloRequest__Output, _greeter_v1_HelloReply__Output>
}
