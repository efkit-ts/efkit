import type { Plugin } from "rolldown";
import MagicString from "magic-string";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { API } from "tsrs/sync";
import type { CompilerOptions, ServiceEntry } from "../types/compiler.js";
import { injectionEdits } from "./injection-edits.js";
import { analyze } from "./tsrs-analyzer.js";

export function injectionPlugin(
  options: CompilerOptions = {},
  load?: () => Map<string, readonly ServiceEntry[]>,
): Plugin & { enforce: "pre" } {
  let api: API | undefined;
  let injections: Map<string, readonly ServiceEntry[]> | undefined;
  const injection: Plugin & { enforce: "pre" } = {
    name: "efkit:injection",
    enforce: "pre",
    transform: {
      filter: { id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      handler(code, id) {
        injections ??= load
          ? load()
          : analyze(
              (api ??= new API({ cwd: process.cwd() })),
              resolve(options.tsconfig ?? "tsconfig.json"),
            );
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
