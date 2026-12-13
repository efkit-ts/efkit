import { compile } from "@tailwindcss/node";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { emailSheet } from "./email-sheet.js";

// `@tailwindcss/node` installs Tailwind beside itself, which is where `@import "tailwindcss/..."` resolves.
const base = dirname(dirname(createRequire(import.meta.url).resolve("@tailwindcss/node")));

/** Compiles the email stylesheet, ready to build the rules of whichever classes a document uses. */
export async function compileCss(
  css: string | undefined,
): Promise<(candidates: readonly string[]) => string> {
  const sheet = await compile(`${emailSheet}\n${css ?? ""}`, { base, onDependency() {} });
  return (candidates) => sheet.build([...candidates]);
}
