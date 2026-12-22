import type { Plugin } from "rolldown";
import { ScriptTarget } from "tsrs/ast";
import { API, ModuleKind, formatDiagnostics } from "tsrs/async";

export function tsrsTransform(): Plugin & { enforce: "pre" } {
  let api: API | undefined;
  return {
    name: "efkit:tsrs-transform",
    enforce: "pre",
    transform: {
      filter: { id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] } },
      async handler(code, id) {
        api ??= new API({ cwd: process.cwd() });
        const output = await api.transpileModule(code, {
          fileName: id,
          reportDiagnostics: true,
          compilerOptions: {
            target: ScriptTarget.ES2022,
            module: ModuleKind.ESNext,
            sourceMap: true,
            inlineSources: true,
            verbatimModuleSyntax: true,
          },
        });
        if (output.diagnostics?.length) {
          this.error(formatDiagnostics(output.diagnostics, api));
        }
        return { code: output.outputText, map: output.sourceMapText ?? null };
      },
    },
    async buildEnd() {
      const closing = api;
      api = undefined;
      await closing?.close();
    },
  };
}
