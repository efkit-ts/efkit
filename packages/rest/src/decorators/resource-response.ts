import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { Response } from "@efkit/schema/http";
import { Schema } from "effect";
import { BusinessResponseMiddleware } from "../middleware/business-response.js";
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
  return applyDecorators(
    Response(status, resultModel),
    UseMiddleware(BusinessResponseMiddleware),
    // Encode after user result hooks; the schema serializer decodes at the default priority.
    UseMiddleware(
      RestResponseMiddleware,
      {
        list: options.list ?? false,
        paged: options.paged ?? false,
        status,
        encode: Schema.encodeUnknownEffect(resultModel),
      },
      { id: "efkit.http.response-serialization", replace: true },
    ),
  );
}
