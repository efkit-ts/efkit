import { Logger } from "effect";
import type { Logger as PinoLogger } from "pino";

export function makePinoLogger(pino: PinoLogger): Logger.Logger<unknown, void> {
  return Logger.make((options) => {
    const { message, cause, annotations, spans, fiberId, timestamp } =
      Logger.formatStructured.log(options);
    const fields = {
      fiberId,
      effectTimestamp: timestamp,
      annotations,
      spans,
      ...(cause === undefined ? {} : { cause }),
      ...(typeof message === "string" ? {} : { message }),
    };
    const text = typeof message === "string" ? message : undefined;
    switch (options.logLevel) {
      case "Fatal":
        pino.fatal(fields, text);
        break;
      case "Error":
        pino.error(fields, text);
        break;
      case "Warn":
        pino.warn(fields, text);
        break;
      case "Info":
        pino.info(fields, text);
        break;
      case "Debug":
        pino.debug(fields, text);
        break;
      case "Trace":
      case "All":
        pino.trace(fields, text);
        break;
      case "None":
        throw new TypeError("Cannot write an Effect log at level None");
    }
  });
}
