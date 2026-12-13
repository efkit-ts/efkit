import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { serviceKey } from "@efkit/core";
import { Get, RecordExports } from "@efkit/http";
import { Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import { PersonRow } from "../models/person-row.models.js";

const samplePeople = [
  { name: "Ada", age: 36 },
  { name: "Grace", age: 45 },
];

@Get("/people/export")
export class ExportPeople implements HttpEventHandler<
  HttpEventContext,
  HttpServerResponse.HttpServerResponse
> {
  *handle() {
    const exports = yield* serviceKey(RecordExports);
    return exports.csv(Stream.fromIterable(samplePeople), PersonRow);
  }
}
