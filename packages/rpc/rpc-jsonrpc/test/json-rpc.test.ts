import type { EventContext, EventErrorContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { EventPriority, Middleware, OnError, OnStage, parseEventType } from "@efkit/events";
import { RpcLifecycle } from "@efkit/rpc";
import { Cause, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { JsonRpcMethod, UseJsonRpc } from "../src/index.js";
import { schema } from "./support/schema.js";
import { withJsonRpc } from "./support/serve.js";
import { declareSum } from "./support/sum.js";
import { wire } from "./support/wire.js";

const { call, failed, invalidRequest, parseError, result } = wire;

/** A batch answers its responses in completion order; sorting by `id` and `code` makes them comparable. */
function sorted(value: unknown) {
  const key = (response: { id?: unknown; error?: { code?: number } }) =>
    `${JSON.stringify(response.id)}:${response.error?.code ?? ""}`;
  return Array.isArray(value)
    ? [...value].sort((left, right) => key(left).localeCompare(key(right)))
    : value;
}

describe("JSON-RPC protocol", () => {
  it("answers the specification's examples", async () => {
    const updated: number[][] = [];
    const Pair = Schema.Tuple([Schema.Number, Schema.Number]);
    const Numbers = Schema.Array(Schema.Number);
    @JsonRpcMethod("subtract")
    @schema.Payload(Pair)
    @schema.Response(Schema.Number)
    class Subtract {
      handle(context: EventContext<unknown, [number, number]>) {
        const [minuend, subtrahend] = context.payload!;
        return minuend - subtrahend;
      }
    }
    @JsonRpcMethod("subtractNamed")
    @schema.Payload(Schema.Struct({ subtrahend: Schema.Number, minuend: Schema.Number }))
    @schema.Response(Schema.Number)
    class SubtractNamed {
      handle(context: EventContext<unknown, { minuend: number; subtrahend: number }>) {
        return context.payload!.minuend - context.payload!.subtrahend;
      }
    }
    @JsonRpcMethod("update")
    @schema.Payload(Numbers)
    @schema.Response(Schema.Void)
    class Update {
      handle(context: EventContext<unknown, number[]>) {
        updated.push(context.payload!);
      }
    }
    @JsonRpcMethod("get_data")
    @schema.Payload(Schema.Struct({}))
    @schema.Response(Schema.Tuple([Schema.String, Schema.Number]))
    class GetData {
      handle() {
        return ["hello", 5];
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [Subtract, SubtractNamed, Update, declareSum(), GetData] })
    class Root {}
    const examples: readonly [string, unknown][] = [
      [call("subtract", [42, 23], 1), result(19, 1)],
      [call("subtract", [23, 42], 2), result(-19, 2)],
      [call("subtractNamed", { subtrahend: 23, minuend: 42 }, 3), result(19, 3)],
      [call("subtractNamed", { minuend: 42, subtrahend: 23 }, 4), result(19, 4)],
      [call("update", [1, 2, 3, 4, 5]), 204],
      [call("foobar"), 204],
      [call("foobar", undefined, "1"), failed(-32601, "Method not found", "1")],
      ['{"jsonrpc": "2.0", "method": "foobar, "params": "bar", "baz]', parseError],
      ['{"jsonrpc": "2.0", "method": 1, "params": "bar"}', invalidRequest],
      [
        '[{"jsonrpc": "2.0", "method": "sum", "params": [1,2,4], "id": "1"}, {"jsonrpc": "2.0", "method"',
        parseError,
      ],
      ["[]", invalidRequest],
      ["[1]", [invalidRequest]],
      ["[1,2,3]", [invalidRequest, invalidRequest, invalidRequest]],
      [
        `[{"jsonrpc": "2.0", "method": "sum", "params": [1,2,4], "id": "1"},
          {"jsonrpc": "2.0", "method": "notify_hello", "params": [7]},
          {"jsonrpc": "2.0", "method": "subtract", "params": [42,23], "id": "2"},
          {"foo": "boo"},
          {"jsonrpc": "2.0", "method": "foo.get", "params": {"name": "myself"}, "id": "5"},
          {"jsonrpc": "2.0", "method": "get_data", "id": "9"}]`,
        [
          result(7, "1"),
          result(19, "2"),
          invalidRequest,
          failed(-32601, "Method not found", "5"),
          result(["hello", 5], "9"),
        ],
      ],
      [
        `[{"jsonrpc": "2.0", "method": "notify_sum", "params": [1,2,4]},
          {"jsonrpc": "2.0", "method": "notify_hello", "params": [7]}]`,
        204,
      ],
      [`[${call("sum", [1, 2, 4], "1")}]`, [result(7, "1")]],
    ];
    await withJsonRpc(Root, async (send) => {
      for (const [body, expected] of examples) {
        const { status, headers, body: text } = await send("/", { body });
        expect(sorted(status === 204 ? 204 : JSON.parse(text)), body).toEqual(sorted(expected));
        if (status !== 204) {
          expect(headers.get("content-type"), body).toBe("application/json");
        }
      }
    });
    expect(updated).toEqual([[1, 2, 3, 4, 5]]);
  });

  it("answers invalid params and internal errors with a fixed message, and reports the failure", async () => {
    const secret = "database password hunter2";
    @JsonRpcMethod("divide")
    @schema.Payload(Schema.Tuple([Schema.Number, Schema.Number]))
    @schema.Response(Schema.Number)
    class Divide {
      handle(context: EventContext<unknown, [number, number]>) {
        const [minuend, divisor] = context.payload!;
        if (divisor === 0) {
          throw new Error(secret);
        }
        return minuend / divisor;
      }
    }
    const reported: [unknown, string][] = [];
    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        reported.push([Cause.squash(context.cause), context.step]);
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [Divide], errorHandlers: [Report] })
    class Root {}
    await withJsonRpc(Root, async (send) => {
      const invalid = await send("/", { body: call("divide", ["bar", 1], 1) });
      expect(JSON.parse(invalid.body)).toEqual(failed(-32602, "Invalid params", 1));
      const internal = await send("/", { body: call("divide", [1, 0], 2) });
      expect(JSON.parse(internal.body)).toEqual(failed(-32603, "Internal error", 2));
      for (const { body } of [invalid, internal]) {
        expect(body).not.toContain(secret);
      }
    });
    expect(reported.map(([error, step]) => [step, String(error)])).toEqual([
      ["rpc.request", expect.stringContaining("InvalidJsonRpcParams")],
      ["rpc.request", `Error: ${secret}`],
    ]);
  });

  it("pins where the serializer deviates from the specification", async () => {
    @Module()
    @UseJsonRpc({ handlers: [declareSum()] })
    class Root {}
    await withJsonRpc(Root, async (send) => {
      // A null `id` is answered as the empty string the serializer assigns it.
      expect(JSON.parse((await send("/", { body: call("sum", [2], null) })).body)).toEqual(
        result(2, ""),
      );
      // The `jsonrpc` member is not checked: a request without it is served.
      const withoutVersion = '{"method":"sum","params":[3],"id":1}';
      expect(JSON.parse((await send("/", { body: withoutVersion })).body)).toEqual(result(3, 1));
      // A response object is not a call.
      const response = '{"jsonrpc":"2.0","result":1,"id":1}';
      expect(JSON.parse((await send("/", { body: response })).body)).toEqual(invalidRequest);
    });
  });

  it("decodes and encodes inside the RpcLifecycle stages of a jsonrpc event", async () => {
    const Count = Schema.Struct({ count: Schema.FiniteFromString });
    const types: string[] = [];
    const stages: string[] = [];
    @Middleware()
    class Inspect {
      @OnStage(RpcLifecycle, "guard", { priority: EventPriority.FIRST })
      guard(context: EventContext<unknown, { count: number }>) {
        expect(context.payload).toEqual({ count: 42 });
        types.push(context.event.type);
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      result(context: EventContext<unknown, { count: number }>) {
        expect(context.result).toEqual({ count: 42 });
        context.result = { count: 43 };
        stages.push("result");
      }
    }
    @JsonRpcMethod("convert")
    @schema.Payload(Count)
    @schema.Response(Count)
    class Convert {
      handle(context: EventContext<unknown, { count: number }>) {
        return context.payload;
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [Convert], middleware: [Inspect] })
    class Root {}
    await withJsonRpc(Root, async (send) => {
      const { body } = await send("/", { body: call("convert", { count: "42" }, 1) });
      expect(JSON.parse(body)).toEqual(result({ count: "43" }, 1));
    });
    expect(stages).toEqual(["guard", "result"]);
    expect(types.map(parseEventType)).toEqual([
      { prefix: "com.efkit", namespace: "jsonrpc", event: "convert" },
    ]);
  });
});
