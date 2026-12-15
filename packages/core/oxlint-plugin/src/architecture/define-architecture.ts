import type { ArchitectureOptions } from "../types/policy.js";
import { compilePattern } from "./compile-pattern.js";

export function defineArchitecture(
  input: ArchitectureOptions | (() => ArchitectureOptions),
): ArchitectureOptions {
  const options = typeof input === "function" ? input() : input;
  function json(value: unknown): void {
    if (value === null || typeof value === "string" || typeof value === "boolean") {
      return;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(json);
      return;
    }
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      Object.values(value).forEach(json);
      return;
    }
    throw new Error(
      "Architecture options must contain only JSON values; factories must return declarative options",
    );
  }
  json(options);
  const directional = [
    ...(options.dependencies || []),
    ...((options.imports && options.imports.rules) || []),
  ];
  for (const rule of directional) {
    const source = compilePattern(rule.from);
    const values = Object.fromEntries([...source.names].map((name) => [name, name]));
    for (const target of [
      ...(rule.ignore ?? []),
      ...(rule.allow ?? []),
      ...(rule.allowTypeOnly ?? []),
      ...(rule.deny ?? []),
    ]) {
      compilePattern(target, values);
    }
  }
  for (const rule of options.naming || []) {
    const source = compilePattern(rule.files);
    const values = Object.fromEntries([...source.names].map((name) => [name, name]));
    compilePattern(rule.match, values);
    for (const pattern of rule.ignore ?? []) {
      compilePattern(pattern, values);
    }
  }
  return options;
}
