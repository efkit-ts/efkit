import type { HttpClient } from "effect/http";
import { bootstrap } from "@efkit/app/host";
import { UseClient } from "@efkit/client";
import { fetchClient } from "@efkit/client-fetch";
import { createToken, Module } from "@efkit/core";
import { Effect } from "effect";

const Api = createToken<HttpClient.HttpClient>("api");
const fakeFetch: typeof fetch = async (input) => {
  const url = input instanceof Request ? input.url : input.toString();
  return new Response(`Reply from ${url}`);
};

@Module()
@UseClient({
  token: Api,
  client: fetchClient({ baseUrl: "https://example.test", fetch: fakeFetch }),
})
class AppModule {}

const app = await bootstrap(AppModule);
try {
  const text = await Effect.runPromise(
    Effect.flatMap(app.get(Api).get("/greeting"), (response) => response.text),
  );
  console.log(text);
} finally {
  await app.shutdown();
}
