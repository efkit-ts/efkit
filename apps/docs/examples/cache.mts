import { createApplication } from "@efkit/app";
import { Cacheable, memory, UseCache, type CachePolicy } from "@efkit/cache";
import { createToken, Module, serviceKey, UseLayer, type ModuleContext } from "@efkit/core";
import { Effect, Schema } from "effect";

const User = Schema.Struct({ id: Schema.String, value: Schema.Number });
type User = typeof User.Type;
const UserById =
  createToken<CachePolicy<[tenant: string, id: string], User, "promise">>("user-by-id");
const CacheTtl = createToken<number>("cache-ttl-ms");
let loads = 0;

class Users {
  @Cacheable(UserById)
  find(_tenant: string, id: string): Promise<User> {
    return Promise.resolve({ id, value: ++loads });
  }
}

@Module()
@UseLayer(CacheTtl, 60_000)
@UseCache({
  adapter: memory({ capacity: 10 }),
  policies: [
    {
      token: UserById,
      kind: "promise",
      namespace: "users.by-id.v1",
      *options() {
        return {
          ttl: yield* serviceKey(CacheTtl),
          key: (tenant: string, id: string) => [tenant, id],
          schema: User,
        };
      },
    },
  ],
})
@UseLayer(Users)
class AppModule {
  *onApplicationExecute(module: ModuleContext) {
    const users = module.get(Users);
    console.log(`first: ${(yield* Effect.promise(() => users.find("team-a", "ada"))).value}`);
    console.log(`cached: ${(yield* Effect.promise(() => users.find("team-a", "ada"))).value}`);
    yield* module.get(UserById).invalidate("team-a", "ada");
    console.log(
      `after invalidation: ${(yield* Effect.promise(() => users.find("team-a", "ada"))).value}`,
    );
  }
}

await Effect.runPromise(createApplication(AppModule));
