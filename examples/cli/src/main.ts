import { createApplication } from "@effex/app";
import { EventBus } from "@effex/events";
import { Greet } from "./modules/greeting/domain/events/greet.events.js";
import { AppModule } from "./app.js";

async function main(): Promise<void> {
  const app = createApplication(AppModule);
  await app.start();
  try {
    console.log(await app.get(EventBus).dispatch(new Greet(process.argv[2] ?? "Effex")));
  } finally {
    await app.shutdown();
  }
}

try {
  await main();
} catch (error: unknown) {
  console.error(error);
  process.exitCode = 1;
}
