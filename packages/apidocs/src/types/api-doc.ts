import type { ModuleClass, ModuleGraph, Token } from "@efkit/core/contracts";
import type { UseHttpOptions } from "@efkit/http";

export type ApiSpec = Readonly<Record<string, unknown>>;

export interface ApiDoc {
  readonly graph: ModuleGraph;
  readonly owner: ModuleClass;
}

export interface ApiAdapter {
  generate(docs: ApiDoc, baseSpecs?: ApiSpec): ApiSpec | Promise<ApiSpec>;
}

export interface UseDocumentsApiOptions extends Pick<
  UseHttpOptions,
  "middleware" | "errorHandlers"
> {
  readonly path: string;
  readonly adapter: Token<ApiAdapter>;
  readonly baseSpecs?: ApiSpec;
}
