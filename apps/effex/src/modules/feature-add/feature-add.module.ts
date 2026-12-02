import { UseCli } from "@effex/cli";
import { Module } from "@effex/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { FeatureAddHandler } from "./presentation/handlers/feature-add.handlers.js";

@Module()
@UseCli({ handlers: [FeatureAddHandler], errorHandlers: [commandErrorHandler()] })
export class FeatureAddModule {}
