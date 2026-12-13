import type { ConsolaInstance } from "consola";
import { Logger } from "effect";

export function makeConsolaLogger(consola: ConsolaInstance): Logger.Logger<unknown, void> {
  return Logger.make((options) => {
    const { message, cause, annotations, spans } = Logger.formatStructured.log(options);
    const details = {
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
      ...(Object.keys(spans).length > 0 ? { spans } : {}),
      ...(cause === undefined ? {} : { cause }),
    };
    const args = Object.keys(details).length > 0 ? [details] : [];
    switch (options.logLevel) {
      case "Fatal":
        consola.fatal(message, ...args);
        break;
      case "Error":
        consola.error(message, ...args);
        break;
      case "Warn":
        consola.warn(message, ...args);
        break;
      case "Info":
        consola.info(message, ...args);
        break;
      case "Debug":
        consola.debug(message, ...args);
        break;
      case "Trace":
      case "All":
        consola.trace(message, ...args);
        break;
      case "None":
        throw new TypeError("Cannot write an Effect log at level None");
    }
  });
}
