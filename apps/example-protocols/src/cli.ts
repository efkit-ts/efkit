import { RpcModule } from "@effex/rpc";
import { AppModule } from "./app.js";

console.log(JSON.stringify(RpcModule.getSchemas(AppModule), null, 2));
