import { resolve } from "node:path";
import { realpathSync } from "node:fs";
import MagicString from "magic-string";
import { API } from "tsrs/sync";
import { analyze } from "./tsrs-analyzer.js";
import { injectionEdits } from "./injection-edits.js";
import type { Plugin } from "rolldown";
import type { CompilerOptions, Injection } from "../types/compiler.js";

export function injectionPlugin(options: CompilerOptions = {}): Plugin & { enforce: "pre" } {
  let api: API | undefined;
  let injections: Map<string, readonly Injection[]> | undefined;
  const injection: Plugin & { enforce: "pre" } = {
    name: "effex:injection",
    enforce: "pre",
    transform: {
      filter: { id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      handler(code, id) {
        api ??= new API({ cwd: process.cwd() });
        injections ??= analyze(api, resolve(options.tsconfig ?? "tsconfig.json"));
        const entries = injections.get(realpathSync(id));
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
    watchChange() {
      api?.close();
      api = undefined;
      injections = undefined;
    },
    buildEnd() {
      api?.close();
      api = undefined;
      injections = undefined;
    },
  };
  return injection;
}
