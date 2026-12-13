import { UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import { Predicate } from "effect";
import type { UseDocumentsApiOptions } from "../types/api-document.js";
import { ApiDocumentModule } from "../api-document.module.js";
import { ApiDocumentHandler } from "../services/api-document-handler.js";

export function UseDocumentsApi({
  path,
  adapter,
  baseSpecs,
  middleware,
  errorHandlers,
}: UseDocumentsApiOptions) {
  if (
    !Predicate.isString(path) ||
    !path.startsWith("/") ||
    path.includes("//") ||
    /[;?#{}*:\\%\s]/.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    throw new TypeError("API document route must be a literal absolute path");
  }
  if (baseSpecs !== undefined && !Predicate.isObject(baseSpecs)) {
    throw new TypeError("API document base must be a parsed JSON object");
  }
  @Get(path as `/${string}`)
  class DocumentRoute extends ApiDocumentHandler {}

  return applyDecorators(
    UseHttp({
      handlers: [DocumentRoute],
      ...(middleware === undefined ? {} : { middleware }),
      ...(errorHandlers === undefined ? {} : { errorHandlers }),
    }),
    UseModule(
      ApiDocumentModule.configure({
        handler: DocumentRoute,
        adapter,
        ...(baseSpecs === undefined ? {} : { baseSpecs }),
      }),
    ),
  );
}
