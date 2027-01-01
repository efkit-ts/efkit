import type { Plugin } from "rolldown";
import MagicString from "magic-string";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { API } from "tsrs/async";
import type { AnalyzedFile, CompilerOptions } from "../types/compiler.js";
import { injectionEdits } from "./injection-edits.js";
import { analyze } from "./tsrs-analyzer.js";

export function injectionPlugin(options: CompilerOptions = {}): Plugin & { enforce: "pre" } {
  let api: API | undefined;
  // Shared by every file the build transforms while the project is analyzed.
  let injections: Promise<Map<string, AnalyzedFile>> | undefined;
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
        const file = realpathSync(id);
        const analysis = () =>
          // A failed analysis is retried by the next file, as a fresh build would.
          (injections ??= analyze(
            (api ??= new API({ cwd: process.cwd() })),
            resolve(options.tsconfig ?? "tsconfig.json"),
          ).catch((error: unknown) => {
            injections = undefined;
            throw error;
          }));
        const analyzing = analysis();
        let source = (await analyzing).get(file);
        // The file changed after the project was analyzed, before the watcher reported it: its
        // offsets belong to the old text, so the project is analyzed again.
        if (source?.entries.length && source.text !== code) {
          // Another file may already have started the new analysis.
          if (injections === analyzing) {
            await reset();
          }
          source = (await analysis()).get(file);
          if (source?.entries.length && source.text !== code) {
            throw new Error(
              `efkit:injection: ${id} differs from the analyzed source; a plugin that rewrites TypeScript must run after the Efkit compiler`,
            );
          }
        }
        const entries = source?.entries;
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
