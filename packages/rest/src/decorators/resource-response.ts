import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { BaseResponse } from "@efkit/schema";
import { Schema } from "effect";
import { RestResponseMiddleware } from "../middleware/rest-response.js";

export function resourceResponse(
  model: Schema.Constraint,
  status: number,
  options: { responses?: false | undefined; list?: boolean; paged?: boolean },
) {
  if (options.responses === false) {
    return applyDecorators();
  }
  const resultModel = Schema.Struct({
    status: Schema.Literal("ok"),
    data: options.list ? Schema.Array(model) : model,
    ...(options.list && options.paged
      ? {
          metadata: Schema.optionalKey(
            Schema.Struct({
              pageIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
              pageSize: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
              total: Schema.Natural,
            }),
          ),
        }
      : {}),
  });
  const business = Schema.Struct({
    status: Schema.Literal("error"),
    error: Schema.Struct({
      name: Schema.Literal("BusinessError"),
      code: Schema.String,
      details: Schema.optionalKey(Schema.String),
    }),
  });
  return applyDecorators(
    UseMiddleware(RestResponseMiddleware, {
      list: options.list ?? false,
      paged: options.paged ?? false,
      status,
      encode: Schema.encodeUnknownEffect(resultModel),
    }),
    BaseResponse(status, resultModel),
    BaseResponse(422, business),
  );
}
