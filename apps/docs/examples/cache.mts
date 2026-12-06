import { bootstrap } from "@efkit/app/host";
import { Cacheable, memory, UseCache, type CachePolicy } from "@efkit/cache";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { Effect, Schema } from "effect";

const User = Schema.Struct({ id: Schema.String, value: Schema.Number });
type User = typeof User.Type;
const UserById =
  createToken<CachePolicy<[tenant: string, id: string], User, "promise">>("user-by-id");
const CacheTtl = createToken<number>("cache-ttl-ms");
let loads = 0;

class Users {
  @Cacheable(UserById)
  async find(_tenant: string, id: string): Promise<User> {
    return { id, value: ++loads };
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
class AppModule {}

const app = await bootstrap(AppModule);
try {
  const users = app.get(Users);
  console.log(`first: ${(await users.find("team-a", "ada")).value}`);
  console.log(`cached: ${(await users.find("team-a", "ada")).value}`);
  await Effect.runPromise(app.get(UserById).invalidate("team-a", "ada"));
  console.log(`after invalidation: ${(await users.find("team-a", "ada")).value}`);
} finally {
  await app.shutdown();
}
