import type { HttpEventHandler } from "@efkit/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expectTypeOf, it } from "vitest";
import type {
  CreateContext,
  DeleteContext,
  ReadManyContext,
  ReadOneContext,
  RestCreateHandler,
  RestDeleteHandler,
  RestGetManyHandler,
  RestGetOneHandler,
  RestUpdateHandler,
  UpdateContext,
} from "../src/index.js";
import {
  Create,
  CreateQueryPayload,
  Delete,
  ReadMany,
  ReadOne,
  Resource,
  Result,
  Update,
} from "../src/index.js";

const Chain = Resource(Schema.Struct({ name: Schema.String }), "chain");
const Hotel = Resource(Schema.Struct({ id: Schema.Number }), {
  name: "hotel",
  idSchema: Schema.FiniteFromString,
  parent: Chain,
});
const RoomData = Schema.Struct({ id: Schema.BigIntFromString, capacity: Schema.FiniteFromString });
const Room = Resource(RoomData, {
  name: "room",
  plural: "rooms",
  idSchema: Schema.BigIntFromString,
  parent: Hotel,
});
const RoomCreate = Schema.Struct({ capacity: Schema.FiniteFromString });
const RoomUpdate = Schema.Struct({ newCapacity: Schema.FiniteFromString });
const Filters = Schema.Struct({ minCapacity: Schema.FiniteFromString });
const RoomQuery = CreateQueryPayload(Filters);
const CustomQuery = Schema.Struct({ limit: Schema.FiniteFromString });

type PayloadOf<H extends { handle(context: never): unknown }> = Parameters<H["handle"]>[0] extends {
  payload: infer P;
}
  ? P
  : never;
type Fields<T> = { [K in keyof T]: T[K] };
type CollectionPath = { readonly chain_id: string; readonly hotel_id: number };
type IndividualPath = CollectionPath & { readonly room_id: bigint };

describe("REST handler contracts", () => {
  it("reads a single decoded resource with decoded ancestor and target IDs", () => {
    type Handler = RestGetOneHandler<typeof Room>;
    type Path = PayloadOf<Handler>["path"];

    @ReadOne(Room)
    class GetRoom implements Handler {
      handle({ payload }: ReadOneContext<typeof Room>) {
        return Result.single({ id: payload.path.room_id, capacity: 2 });
      }
    }

    expectTypeOf(GetRoom.prototype).toExtend<Handler>();
    expectTypeOf<Fields<Path>>().toEqualTypeOf<Fields<IndividualPath>>();
    expectTypeOf<{ chain_id: string; hotel_id: string; room_id: bigint }>().not.toExtend<Path>();
    expectTypeOf<{ chain_id: string; hotel_id: number; room_id: string }>().not.toExtend<Path>();
    expectTypeOf(Result.single({ id: "7", capacity: "2" })).not.toExtend<
      ReturnType<Handler["handle"]>
    >();
  });

  it("reads many with the decoded predefined query, without a target ID", () => {
    type Handler = RestGetManyHandler<typeof Room, typeof RoomQuery>;
    type Payload = PayloadOf<Handler>;
    type Query = Payload["query"];

    @ReadMany(Room, RoomQuery)
    class ListRooms implements Handler {
      handle({ payload }: ReadManyContext<typeof Room, typeof RoomQuery>) {
        const capacity = payload.query.filter?.minCapacity ?? 2;
        return Promise.resolve(Result.multiple([{ id: 7n, capacity }]));
      }
    }

    expectTypeOf(ListRooms.prototype).toExtend<Handler>();
    expectTypeOf<Fields<Payload["path"]>>().toEqualTypeOf<CollectionPath>();
    expectTypeOf<Query>().toEqualTypeOf<typeof RoomQuery.Type>();
    expectTypeOf<NonNullable<Query["filter"]>>().toEqualTypeOf<{ readonly minCapacity: number }>();
    expectTypeOf<NonNullable<Query["paging"]>["index"]>().toEqualTypeOf<number>();
    expectTypeOf<NonNullable<Query["paging"]>["size"]>().toEqualTypeOf<number>();
    expectTypeOf<NonNullable<Query["sort"]>>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<{ filter: { minCapacity: string } }>().not.toExtend<Query>();
    expectTypeOf(Promise.resolve(Result.single({ id: 7n, capacity: 2 }))).not.toExtend<
      ReturnType<Handler["handle"]>
    >();
  });

  it("uses the application's decoded query type instead of the predefined fields", () => {
    type Handler = RestGetManyHandler<typeof Room, typeof CustomQuery>;
    type Query = PayloadOf<Handler>["query"];

    @ReadMany(Room, CustomQuery)
    class SearchRooms implements Handler {
      handle({ payload }: ReadManyContext<typeof Room, typeof CustomQuery>) {
        return Result.multiple([{ id: 7n, capacity: payload.query.limit }], 0);
      }
    }

    expectTypeOf(SearchRooms.prototype).toExtend<Handler>();
    expectTypeOf<Query>().toEqualTypeOf<{ readonly limit: number }>();
    expectTypeOf<{ limit: string }>().not.toExtend<Query>();
  });

  it("creates from a decoded body and ancestor IDs and accepts an Effect result", () => {
    type Handler = RestCreateHandler<typeof Room, typeof RoomCreate>;
    type Payload = PayloadOf<Handler>;

    @Create(Room, RoomCreate)
    class CreateRoom implements Handler {
      handle({ payload }: CreateContext<typeof Room, typeof RoomCreate>) {
        return Effect.succeed(Result.single({ id: 7n, capacity: payload.body.capacity }));
      }
    }

    expectTypeOf(CreateRoom.prototype).toExtend<Handler>();
    expectTypeOf<Fields<Payload["path"]>>().toEqualTypeOf<CollectionPath>();
    expectTypeOf<Payload["body"]>().toEqualTypeOf<{ readonly capacity: number }>();
    expectTypeOf<typeof RoomCreate.Encoded>().not.toExtend<Payload["body"]>();
    expectTypeOf(Effect.succeed(Result.empty())).not.toExtend<ReturnType<Handler["handle"]>>();
  });

  it("updates from a decoded body and individual path and accepts a generator result", () => {
    type Handler = RestUpdateHandler<typeof Room, typeof RoomUpdate>;
    type Payload = PayloadOf<Handler>;

    @Update(Room, RoomUpdate)
    class UpdateRoom implements Handler {
      *handle({ payload }: UpdateContext<typeof Room, typeof RoomUpdate>) {
        const id = yield* Effect.succeed(payload.path.room_id);
        return Result.single({ id, capacity: payload.body.newCapacity });
      }
    }

    expectTypeOf(UpdateRoom.prototype).toExtend<Handler>();
    expectTypeOf<Fields<Payload["path"]>>().toEqualTypeOf<Fields<IndividualPath>>();
    expectTypeOf<Payload["body"]>().toEqualTypeOf<{ readonly newCapacity: number }>();
    expectTypeOf<typeof RoomUpdate.Encoded>().not.toExtend<Payload["body"]>();
    expectTypeOf<Generator<unknown, { data: { id: bigint } }, unknown>>().not.toExtend<
      ReturnType<Handler["handle"]>
    >();
  });

  it("deletes by individual path but cannot return a resource", () => {
    type Handler = RestDeleteHandler<typeof Room>;

    @Delete(Room)
    class DeleteRoom implements Handler {
      handle(_context: DeleteContext<typeof Room>) {
        return Result.empty();
      }
    }

    expectTypeOf(DeleteRoom.prototype).toExtend<Handler>();
    expectTypeOf<Fields<PayloadOf<Handler>["path"]>>().toEqualTypeOf<Fields<IndividualPath>>();
    expectTypeOf(Result.single({ id: 7n, capacity: 2 })).not.toExtend<
      ReturnType<Handler["handle"]>
    >();
  });

  it("omits query when no schema is declared and permits native HTTP responses with opt-out", () => {
    type Handler = HttpEventHandler<
      ReadManyContext<typeof Room>,
      HttpServerResponse.HttpServerResponse
    >;

    @ReadMany(Room, undefined, { response: false })
    class ExportRooms implements Handler {
      handle({ payload }: ReadManyContext<typeof Room>) {
        return HttpServerResponse.text(`Rooms for hotel ${payload.path.hotel_id}`);
      }
    }

    expectTypeOf(ExportRooms.prototype).toExtend<Handler>();
    expectTypeOf<keyof PayloadOf<RestGetManyHandler<typeof Room>>>().toEqualTypeOf<"path">();
  });
});
