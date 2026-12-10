import { Module, serviceKey, SettingsService, UseLayer } from "@efkit/core";
import { GreetingService } from "./application/services/greeting.service.js";
import { GreetingRepository } from "./contracts/abstracts/greeting-repository.abstract.js";
import { InMemoryGreetingRepository } from "./infrastructure/repositories/in-memory-greeting.repositories.js";
import { GreetCommand } from "./presentation/commands/greet.commands.js";

/** The application settings this module owns, passed to `createApplication` under `"@app/greeting"`. */
interface GreetingSettings {
  readonly prefix?: string;
  readonly suffix?: string;
  readonly recipient?: string;
}

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/greeting": GreetingSettings;
  }
}

@Module({ visibility: "global", namespace: "app", name: "greeting" })
@UseLayer({
  token: GreetingRepository,
  *use() {
    const settings = yield* serviceKey(SettingsService);
    if (!settings.hasModuleSetting("@app/greeting")) {
      throw new TypeError("Pass prefix and suffix in the @app/greeting settings");
    }
    const { prefix, suffix } = settings.getModuleSetting("@app/greeting");
    if (typeof prefix !== "string" || typeof suffix !== "string") {
      throw new TypeError("Set prefix and suffix in the @app/greeting settings");
    }
    return new InMemoryGreetingRepository(prefix, suffix);
  },
})
@UseLayer({
  token: GreetingService,
  *use() {
    return new GreetingService(yield* serviceKey(GreetingRepository));
  },
})
@UseLayer(GreetCommand)
export class GreetingModule {}
