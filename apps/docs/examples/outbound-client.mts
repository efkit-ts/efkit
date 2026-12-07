import type { HttpClient } from "effect/http";
import { createApplication } from "@efkit/app";
import { UseClient } from "@efkit/client";
import { fetchClient } from "@efkit/client-fetch";
import { createToken, Module, type ModuleContext } from "@efkit/core";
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
class AppModule {
  *onApplicationExecute(module: ModuleContext) {
    const response = yield* module.get(Api).get("/greeting");
    console.log(yield* response.text);
  }
}

await Effect.runPromise(createApplication(AppModule));
