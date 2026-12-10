import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { serviceKey } from "@efkit/core";
import { Post, RecordImports } from "@efkit/http";
import { Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import { Person } from "../models/person.models.js";

@Post("/people/import")
export class ImportPeople implements HttpEventHandler<
  HttpEventContext,
  HttpServerResponse.HttpServerResponse
> {
  *handle(context: HttpEventContext) {
    const imports = yield* serviceKey(RecordImports);
    const imported = yield* Stream.runCount(imports.csv(context.request, Person));
    return HttpServerResponse.jsonUnsafe({ imported });
  }
}
