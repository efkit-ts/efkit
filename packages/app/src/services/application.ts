import { Context } from "effect";
import type { Application as ApplicationServices } from "../types/application.js";

export class Application extends Context.Service<Application, ApplicationServices>()(
  "effex/Application",
) {}
