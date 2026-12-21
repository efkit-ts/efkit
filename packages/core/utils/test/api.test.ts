import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  ApiArguments,
  ApiErrorShape,
  ApiFailure,
  ApiOperationOf,
  ApiRequest,
  ApiResult,
  ApiSuccess,
  PathsWithMethod,
} from "../src/index.js";
import { createApi } from "../src/index.js";

type Order = { id: string; item: string; quantity: number };
type NewOrder = { item: string; quantity: number };
type OrderPatch = { quantity?: number };
type Problem = { title: string };

interface Paths {
  "/orders": {
    get: {
      request: {
        query?: {
          status?: "open" | "shipped";
          limit?: number;
          tag?: string[];
        };
        headers?: {
          "x-request-id"?: string;
        };
      };
      responses: {
        "200": Order[];
      };
    };
    post: {
      request: {
        body: NewOrder;
      };
      responses: {
        "201": Order;
        "422": Problem;
      };
    };
  };
  "/orders/{id}": {
    get: {
      request: {
        path: {
          id: string;
        };
      };
      responses: {
        "200": Order;
        "404": Problem;
      };
    };
    put: {
      request: {
        path: {
          id: string;
        };
        body?: OrderPatch;
      };
      responses: {
        "200": Order;
      };
    };
    patch: {
      request: {
        path: {
          id: string;
        };
        body?: OrderPatch;
      };
      responses: {
        "200": Order;
      };
    };
    delete: {
      request: {
        path: {
          id: string;
        };
      };
      responses: {
        "204": undefined;
      };
    };
  };
  "/search": {
    get: {
      request: {
        query: {
          q: string;
          page?: number;
        };
        headers: {
          "x-api-key": string;
        };
      };
      responses: {
        default: Problem;
      };
    };
  };
}

describe("createApi", () => {
  it("is typed by the generated paths: parameters, bodies, results and declared errors", () => {
    const api = createApi<Paths>();
    const calls = () => {
      const order = api.get("/orders/{id}", { id: "1" });
      expectTypeOf(order).toEqualTypeOf<
        ApiRequest<Order, ApiErrorShape & { readonly status: 404; readonly body: Problem }>
      >();
      expectTypeOf(api.post("/orders", undefined, { item: "tea", quantity: 0 })).toEqualTypeOf<
        ApiRequest<Order, ApiErrorShape & { readonly status: 422; readonly body: Problem }>
      >();
      expectTypeOf(api.delete("/orders/{id}", { id: "1" })).toEqualTypeOf<
        ApiRequest<undefined, never>
      >();
      expectTypeOf<ApiSuccess<Paths["/search"]["get"]>>().toEqualTypeOf<Problem>();
      expectTypeOf<ApiFailure<Paths["/search"]["get"]>>().toEqualTypeOf<
        ApiErrorShape & { readonly status: number; readonly body: Problem }
      >();
      expectTypeOf<PathsWithMethod<Paths, "delete">>().toEqualTypeOf<"/orders/{id}">();
      expectTypeOf<ApiOperationOf<Paths, "/orders/{id}", "get">>().toEqualTypeOf<
        Paths["/orders/{id}"]["get"]
      >();
      expectTypeOf<ApiResult<Paths["/orders/{id}"]["get"]>>().toEqualTypeOf<
        ApiRequest<Order, ApiErrorShape & { readonly status: 404; readonly body: Problem }>
      >();
      const patchArgs: ApiArguments<Paths["/orders/{id}"]["patch"], "patch"> = [
        { id: "1" },
        { quantity: 2 },
        { headers: { "x-request-id": "r" } },
      ];
      const patchWithoutBody: ApiArguments<Paths["/orders/{id}"]["patch"], "patch"> = [{ id: "1" }];
      expect([patchArgs, patchWithoutBody]).toHaveLength(2);
      return [
        api.get("/orders"),
        api.get(
          "/orders",
          { status: "open", tag: ["a", "b"] },
          { headers: { "x-request-id": "r" } },
        ),
        api.post("/orders", undefined, { item: "tea", quantity: 1 }),
        api.put("/orders/{id}", { id: "1" }),
        api.put("/orders/{id}", { id: "1" }, { quantity: 2 }),
        api.patch("/orders/{id}", { id: "1" }),
        api.patch("/orders/{id}", { id: "1" }, { quantity: 2 }),
        api.get("/search", { q: "tea" }, { headers: { "x-api-key": "k" } }),
        // @ts-expect-error The path parameter is required.
        api.get("/orders/{id}"),
        // @ts-expect-error The path parameter has the spec's type.
        api.get("/orders/{id}", { id: 1 }),
        // @ts-expect-error A required body.
        api.post("/orders", undefined),
        // @ts-expect-error The body must match the spec.
        api.post("/orders", undefined, { item: "tea" }),
        // @ts-expect-error A query value outside the enum.
        api.get("/orders", { status: "lost" }),
        // @ts-expect-error A path the spec does not declare.
        api.get("/nope"),
        // @ts-expect-error A method the path does not declare.
        api.post("/orders/{id}", { id: "1" }),
        // @ts-expect-error A query parameter the spec does not declare.
        api.get("/orders", { statu: "open" }),
        // @ts-expect-error A required header needs options.
        api.get("/search", { q: "tea" }),
        // @ts-expect-error A required header cannot be omitted.
        api.get("/search", { q: "tea" }, {}),
      ];
    };
    expect(calls).toBeTypeOf("function");
  });

  it("supports untyped loose calls and returns a request with unknown success and error shape", () => {
    const loose = createApi();
    expectTypeOf(loose.get("/anything")).toEqualTypeOf<ApiRequest<unknown, ApiErrorShape>>();
    expectTypeOf(loose.post("/orders", undefined, { whatever: 1 })).toEqualTypeOf<
      ApiRequest<unknown, ApiErrorShape>
    >();
    const request = loose.get(
      "/orders/{id}",
      { id: "a b", expand: true },
      { headers: { "x-a": "b" } },
    );
    expect(request).toEqual({
      method: "GET",
      url: "/orders/a%20b?expand=true",
      headers: { "x-a": "b" },
    });
  });

  it("builds relative descriptors with encoded paths, repeated query values and merged headers", () => {
    const api = createApi<Paths>();
    const path = api.get("/orders/{id}", { id: "a b/c?d#e" });
    expect(path).toEqual({ method: "GET", url: "/orders/a%20b%2Fc%3Fd%23e" });
    expect(Object.keys(path)).toEqual(["method", "url"]);
    expect(Object.getOwnPropertySymbols(path)).toEqual([]);

    const list = api.get(
      "/orders",
      { status: "open", limit: 5, tag: ["x", "y"] },
      { headers: { "x-request-id": "r-1" } },
    );
    expect(list).toEqual({
      method: "GET",
      url: "/orders?status=open&limit=5&tag=x&tag=y",
      headers: { "x-request-id": "r-1" },
    });

    const loose = createApi();
    const skipped = loose.get("/orders", {
      status: undefined,
      limit: undefined,
      tag: ["a", undefined, "b"],
    });
    expect(skipped).toEqual({ method: "GET", url: "/orders?tag=a&tag=b" });

    const encoded = api.get("/orders", { tag: ["a b", "c&d"] });
    expect(encoded.url).toBe("/orders?tag=a+b&tag=c%26d");
  });

  it("carries bodies as plain data for post, put and patch and omits absent bodies", () => {
    const api = createApi<Paths>();
    const body: NewOrder = { item: "tea", quantity: 3 };
    const created = api.post("/orders", undefined, body);
    expect(created.method).toBe("POST");
    expect(created.url).toBe("/orders");
    expect(created.body).toBe(body);
    expect(created).toEqual({ method: "POST", url: "/orders", body });

    const put = api.put("/orders/{id}", { id: "1" }, { quantity: 2 });
    expect(put).toEqual({ method: "PUT", url: "/orders/1", body: { quantity: 2 } });

    const patch = api.patch("/orders/{id}", { id: "1" });
    expect(patch).toEqual({ method: "PATCH", url: "/orders/1" });
    expect("body" in patch).toBe(false);

    const removed = api.delete("/orders/{id}", { id: "1" });
    expect(removed).toEqual({ method: "DELETE", url: "/orders/1" });
  });

  it("filters undefined header values and converts scalar header values", () => {
    const loose = createApi();
    const request = loose.get("/anything", undefined, {
      headers: {
        "x-number": 7 as unknown as string,
        "x-boolean": true as unknown as string,
        "x-missing": undefined as unknown as string,
      },
    });
    expect(request.headers).toEqual({ "x-number": "7", "x-boolean": "true" });
  });

  it("appends query values to a template that already has a query string", () => {
    const loose = createApi();
    expect(loose.get("/search?x=1", { y: "2" }).url).toBe("/search?x=1&y=2");
  });

  it("rejects missing or non-scalar path, query and header values", () => {
    const loose = createApi();
    expect(() => loose.get("/orders/{id}")).toThrow("Missing path parameter id for /orders/{id}");
    expect(() => loose.get("/orders/{id}", { id: { nested: true } })).toThrow(
      "Path parameter id must be a string, number or boolean",
    );
    expect(() => loose.get("/orders", { query: { nested: true } })).toThrow(
      "Query parameter query must be a string, number or boolean",
    );
    expect(() =>
      loose.get("/orders", undefined, {
        headers: { "x-bad": { nested: true } as unknown as string },
      }),
    ).toThrow("Header x-bad must be a string, number or boolean");
  });
});
