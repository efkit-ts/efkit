import type { Plugin } from "rolldown";
import MagicString from "magic-string";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { API } from "tsrs/async";
import type { CompilerOptions, ServiceEntry } from "../types/compiler.js";
import { injectionEdits } from "./injection-edits.js";
import { analyze } from "./tsrs-analyzer.js";

export function injectionPlugin(options: CompilerOptions = {}): Plugin & { enforce: "pre" } {
  let api: API | undefined;
  // Shared by every file the build transforms while the project is analyzed.
  let injections: Promise<Map<string, readonly ServiceEntry[]>> | undefined;
  const reset = async (): Promise<void> => {
    const closing = api;
    api = undefined;
    injections = undefined;
    await closing?.close();
  };
  const injection: Plugin & { enforce: "pre" } = {
    name: "efkit:injection",
    enforce: "pre",
    transform: {
      filter: { id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      async handler(code, id) {
        // A failed analysis is retried by the next file, as a fresh build would.
        injections ??= analyze(
          (api ??= new API({ cwd: process.cwd() })),
          resolve(options.tsconfig ?? "tsconfig.json"),
        ).catch((error: unknown) => {
          injections = undefined;
          throw error;
        });
        const entries = (await injections).get(realpathSync(id));
        if (!entries?.length) {
          return null;
        }
        const transformed = new MagicString(code);
        for (const edit of injectionEdits(code, entries)) {
          transformed.appendLeft(edit.position, edit.content);
        }
        return {
          code: transformed.toString(),
          map: transformed.generateMap({ source: id, includeContent: true, hires: true }),
        };
      },
    },
    watchChange: reset,
    buildEnd: reset,
  };
  return injection;
}
