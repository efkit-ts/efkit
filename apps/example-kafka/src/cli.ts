import { getAsyncAPI } from "@effex/schema/messaging";
import { AppModule } from "./app.js";

console.log(JSON.stringify(getAsyncAPI(AppModule), null, 2));
