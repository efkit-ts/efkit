# @efkit/rest

Declare REST resources with Effect schemas and register their handlers with
`@UseHttp`. Routes use the existing HTTP lifecycle, payload validation and
error-handler ordering. Response values are encoded through their declared
schemas before JSON serialization.

```ts
import type { ReadOneContext, ReadOneResourceHandler } from "@efkit/rest";
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ReadOne, Resource } from "@efkit/rest";
import { Schema } from "effect";

const Person = Schema.Struct({ id: Schema.String, name: Schema.String });
const People = Resource(Person, { name: "person", plural: "people" });

@ReadOne(People)
class FindPerson implements ReadOneResourceHandler<typeof People> {
  handle({ payload }: ReadOneContext<typeof People>) {
    return { id: payload.path.person_id, name: "Ada" };
  }
}

@Module()
@UseHttp({ handlers: [FindPerson] })
class App {}
```

`Resource(model, name)` accepts a string or `{ name, plural?, id?, parent? }`.
Names are identifiers; `plural` may also contain hyphens. Without `plural`,
the same name is used for individual and collection routes. An individual
route uses `/:name_id` after the singular name. A parent uses its collection
name and ID before the child route. ID schemas default to `Schema.String`;
each ID is decoded independently. Duplicate names in a parent chain are
rejected.

`Create`, `Read`, `ReadOne`, `Update` and `Delete` declare POST, collection
GET, individual GET, PUT and DELETE respectively. `Create(resource, payload)`
and `Update(resource, payload)` require an Effect schema for the body, which
may differ from the resource model. Use `CreateContext<typeof resource, typeof payload>`
and `CreateResourceHandler<typeof resource, typeof payload>`, or the corresponding
`UpdateContext` and `UpdateResourceHandler`, to type the decoded body.
`CreateContext`, `ReadContext`, `ReadOneContext`, `UpdateContext`,
`DeleteContext` and their `*ResourceHandler` interfaces describe decoded
paths, bodies and results. Handlers may return values, promises, Effects or
generators.

## Lists

`Read(resource, CreateQueryPayload(filterSchema))` accepts optional
`filter`, `page[index]`, `page[size]` and `sort` query parameters. For
example, `filter[role]=admin&filter[role]=editor&page[index]=1&page[size]=10&sort=-age,name`
decodes to `{ filter: { role: ["admin", "editor"] }, paging: { index: 1,
size: 10 }, sort: ["-age", "name"] }`. Page numbers and sizes are positive
integers. Query strings are limited to 8192 characters, 100 entries and eight
bracket levels; malformed percent encodings, dotted keys and malformed bracket
paths are rejected.

For the predefined query, return `{ data, total }`; `total` is the number of
matching items, including zero. With `QueryInput = CreateQueryPayload(filter)`,
use `ReadContext<typeof People, typeof QueryInput>` and
`ReadResourceHandler<typeof People, typeof QueryInput>` to type the query.
An unpaged handler may return an array; a paged result must supply a total.
A custom Effect query schema can instead be passed as `Read`'s second
argument; it receives bracket-notation input but does not enable automatic
paging metadata or sort splitting.

## Responses and errors

Default success responses contain `{ status: "ok", data }`. POST uses 201;
the other CRUD operations use 200. A predefined list query with both paging
parameters adds `metadata: { pageIndex, pageSize, total }`. `BusinessError`
accepts a code and optional string details and, by default, produces a 422
response `{ status: "error", error: { name: "BusinessError", code, details? } }`.
Schema validation failures retain their original errors; HTTP responds with
400 when they are not handled. Registered `errorHandlers` get the first chance
to respond and no error handler is installed by this package. To include a
registered error handler's response in OpenAPI, annotate that handler with
`@BaseResponse(422, errorSchema)` from `@efkit/schema`. The handler still
returns the HTTP response. The automatic business-error fallback does not
declare an OpenAPI response. If a registered handler declares a different 422
schema but does not match `BusinessError`, that declaration does not describe
the fallback's 422 body. Ensure the declared schema covers every 422 response
the route can return.

Pass `{ responses: false }` as an operation's options to disable the default
success schema and envelopes. For `Create` and `Update`, options follow the
body schema: `Create(resource, payload, { responses: false })` or
`Update(resource, payload, { responses: false })`. For `Read`, options are
the third argument: `Read(resource, query, { responses: false })`. Attach `@Response` from
`@efkit/schema/http` or return an `HttpServerResponse`, and register error
handlers to provide custom error responses. Without one, a business failure
in custom mode receives an empty 500 response.
