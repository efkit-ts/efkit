import { ProtobufDescriptorProto } from "effect/protobuf";
import type { GrpcProtoFile } from "../types/grpc.js";
import type { GrpcMessage, GrpcScalar } from "../types/message.js";
import type { GrpcBinding } from "../types/plan.js";

const FieldLabel = ProtobufDescriptorProto.FieldDescriptorProto_Label;
const FieldType = ProtobufDescriptorProto.FieldDescriptorProto_Type;

const scalarTypes: Record<GrpcScalar, ProtobufDescriptorProto.FieldDescriptorProto_Type> = {
  bool: FieldType.TYPE_BOOL,
  bytes: FieldType.TYPE_BYTES,
  double: FieldType.TYPE_DOUBLE,
  fixed32: FieldType.TYPE_FIXED32,
  float: FieldType.TYPE_FLOAT,
  int32: FieldType.TYPE_INT32,
  sfixed32: FieldType.TYPE_SFIXED32,
  sint32: FieldType.TYPE_SINT32,
  string: FieldType.TYPE_STRING,
  uint32: FieldType.TYPE_UINT32,
};

export interface GrpcProtoSource extends GrpcProtoFile {
  readonly descriptor: ProtobufDescriptorProto.FileDescriptorProto;
}

interface ProtoPackage {
  readonly messages: Map<string, readonly [message: GrpcMessage, source: string]>;
  readonly services: Map<string, readonly GrpcBinding[]>;
}

function compare(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

const byName = <T>([a]: readonly [string, T], [b]: readonly [string, T]): number => compare(a, b);
const byRpc = (a: GrpcBinding, b: GrpcBinding): number => compare(a.method.rpc, b.method.rpc);

function comment(doc: string | undefined, indent = ""): string {
  return doc === undefined
    ? ""
    : doc
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => (line ? `${indent}// ${line}\n` : `${indent}//\n`))
        .join("");
}

function fields(message: GrpcMessage) {
  return Object.entries(message.fields).sort(([, a], [, b]) => a.number - b.number);
}

function messageSource(message: GrpcMessage): string {
  const source = fields(message)
    .map(
      ([name, field]) =>
        `  ${field.repeated ? "repeated " : ""}${field.type} ${name} = ${field.number};\n`,
    )
    .join("");
  return `${comment(message.doc)}message ${message.name} {\n${source}}`;
}

function messageDescriptor(message: GrpcMessage): ProtobufDescriptorProto.DescriptorProto {
  return {
    name: message.name,
    field: fields(message).map(([name, field]) => ({
      name,
      number: field.number,
      label: field.repeated ? FieldLabel.LABEL_REPEATED : FieldLabel.LABEL_OPTIONAL,
      type: scalarTypes[field.type],
    })),
  };
}

// `.{package}.{Message}`: the reference protoc writes into text and descriptors alike.
const typeRef = (prefix: string, message: GrpcMessage): string => `.${prefix}${message.name}`;

const stream = (binding: GrpcBinding) => (binding.method.stream === true ? "stream " : "");

function serviceSource(name: string, rpcs: readonly GrpcBinding[], prefix: string) {
  const methods = rpcs
    .map(
      (binding) =>
        `${comment(binding.doc, "  ")}  rpc ${binding.method.rpc}(${stream(binding)}${typeRef(prefix, binding.request)}) returns (${typeRef(prefix, binding.response)});`,
    )
    .join("\n");
  return `service ${name} {\n${methods}\n}`;
}

function serviceDescriptor(
  name: string,
  rpcs: readonly GrpcBinding[],
  prefix: string,
): ProtobufDescriptorProto.ServiceDescriptorProto {
  return {
    name,
    method: rpcs.map((binding) => ({
      name: binding.method.rpc,
      input_type: typeRef(prefix, binding.request),
      output_type: typeRef(prefix, binding.response),
      ...(binding.method.stream === true ? { client_streaming: true } : {}),
    })),
  };
}

function addMessage(pkg: ProtoPackage, message: GrpcMessage, prefix: string) {
  const source = messageSource(message);
  const previous = pkg.messages.get(message.name);
  if (previous !== undefined && previous[1] !== source) {
    throw new Error(`Conflicting protobuf definitions for ${prefix}${message.name}`);
  }
  pkg.messages.set(message.name, [message, source]);
}

export function emitProto(
  services: ReadonlyMap<string, GrpcBinding[]>,
): readonly GrpcProtoSource[] {
  const packages = new Map<string, ProtoPackage>();
  for (const [service, rpcs] of services) {
    const split = service.lastIndexOf(".");
    const name = split === -1 ? "" : service.slice(0, split);
    const prefix = name ? `${name}.` : "";
    let pkg = packages.get(name);
    if (pkg === undefined) {
      pkg = { messages: new Map(), services: new Map() };
      packages.set(name, pkg);
    }
    pkg.services.set(service.slice(split + 1), rpcs.toSorted(byRpc));
    for (const rpc of rpcs) {
      addMessage(pkg, rpc.request, prefix);
      addMessage(pkg, rpc.response, prefix);
    }
  }
  return Object.freeze(
    [...packages].sort(byName).map(([name, pkg]) => {
      const prefix = name ? `${name}.` : "";
      const messages = [...pkg.messages].sort(byName).map(([, entry]) => entry);
      const services = [...pkg.services].sort(byName);
      const file = name ? `${name}.proto` : "_services.proto";
      const packageStatement = name ? `\npackage ${name};` : "";
      return Object.freeze({
        name: file,
        content:
          [
            `syntax = "proto3";${packageStatement}`,
            ...messages.map(([, source]) => source),
            ...services.map(([service, rpcs]) => serviceSource(service, rpcs, prefix)),
          ].join("\n\n") + "\n",
        descriptor: {
          name: file,
          syntax: "proto3",
          ...(name && { package: name }),
          message_type: messages.map(([message]) => messageDescriptor(message)),
          service: services.map(([service, rpcs]) => serviceDescriptor(service, rpcs, prefix)),
        },
      });
    }),
  );
}
