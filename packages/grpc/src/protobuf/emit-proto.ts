import type { GrpcProtoFile } from "../types/grpc.js";
import type { GrpcMessage } from "../types/message.js";
import type { GrpcBinding } from "../types/plan.js";

interface ProtoPackage {
  readonly messages: Map<string, string>;
  readonly services: Map<string, GrpcBinding[]>;
}

function compare(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function comment(doc: string | undefined, indent = ""): string {
  return doc === undefined
    ? ""
    : doc
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => `${indent}// ${line}\n`)
        .join("");
}

function messageSource(message: GrpcMessage): string {
  const fields = Object.entries(message.fields)
    .sort(([, a], [, b]) => a.number - b.number)
    .map(
      ([name, field]) =>
        `  ${field.repeated ? "repeated " : ""}${field.type} ${name} = ${field.number};`,
    )
    .map((field) => `${field}\n`)
    .join("");
  return `${comment(message.doc)}message ${message.name} {\n${fields}}`;
}

function addMessage(pkg: ProtoPackage, message: GrpcMessage, name: string) {
  const source = messageSource(message);
  const previous = pkg.messages.get(message.name);
  if (previous !== undefined && previous !== source) {
    throw new Error(`Conflicting protobuf definitions for ${name}${message.name}`);
  }
  pkg.messages.set(message.name, source);
}

function serviceSource(name: string, rpcs: GrpcBinding[], prefix: string) {
  const methods = rpcs
    .toSorted((a, b) => compare(a.method.rpc, b.method.rpc))
    .map(
      (binding) =>
        `${comment(binding.method.doc, "  ")}  rpc ${binding.method.rpc}(.${prefix}${binding.request.name}) returns (.${prefix}${binding.response.name});`,
    );
  return `service ${name} {\n${methods.join("\n")}\n}`;
}

export function emitProto(services: ReadonlyMap<string, GrpcBinding[]>): readonly GrpcProtoFile[] {
  const packages = new Map<string, ProtoPackage>();
  for (const [service, rpcs] of services) {
    const split = service.lastIndexOf(".");
    const name = split === -1 ? "" : service.slice(0, split);
    const pkg = packages.get(name) ?? { messages: new Map(), services: new Map() };
    packages.set(name, pkg);
    pkg.services.set(service.slice(split + 1), rpcs);
    for (const rpc of rpcs) {
      addMessage(pkg, rpc.request, name ? `${name}.` : "");
      addMessage(pkg, rpc.response, name ? `${name}.` : "");
    }
  }
  return Object.freeze(
    [...packages]
      .sort(([a], [b]) => compare(a, b))
      .map(([name, pkg]) => {
        const messages = [...pkg.messages.keys()]
          .sort(compare)
          .map((key) => pkg.messages.get(key)!);
        const prefix = name ? `${name}.` : "";
        const services = [...pkg.services.keys()]
          .sort(compare)
          .map((key) => serviceSource(key, [...pkg.services.get(key)!], prefix));
        const packageLine = name ? `\npackage ${name};` : "";
        const header = `syntax = "proto3";${packageLine}`;
        return Object.freeze({
          name: name ? `${name}.proto` : "_services.proto",
          content: [header, ...messages, ...services].join("\n\n") + "\n",
        });
      }),
  );
}
