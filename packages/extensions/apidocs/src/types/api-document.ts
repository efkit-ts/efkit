import type { Token } from "@efkit/core/contracts";
import type { UseHttpOptions } from "@efkit/http";
import type { HttpDeclaration, MessageDeclaration } from "@efkit/schema/generators/documents";

/** Parsed JSON document, such as an OpenAPI or AsyncAPI base specification. */
export type ApiSpec = Readonly<Record<string, unknown>>;

/** Application declarations, without a module graph or access to its providers. */
export interface ApiDoc {
  readonly title: string;
  readonly http: readonly HttpDeclaration[];
  readonly messaging: readonly MessageDeclaration[];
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
