// The browser the checks drive, found without a location of its own: the executable that
// `CHROME_PATH` names, else a Chrome or Chromium that the `PATH` names, else the Chrome that
// Playwright finds installed.
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { chromium } from "playwright-core";

const names = ["google-chrome", "chromium", "chromium-browser", "chrome"];

async function onPath() {
  const directories = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const directory of directories) {
    for (const name of names) {
      const candidate = join(directory, name);
      const runnable = await access(candidate, constants.X_OK).then(
        () => true,
        () => false,
      );
      if (runnable) {
        return candidate;
      }
    }
  }
  return undefined;
}

export async function launchBrowser() {
  const executablePath = process.env.CHROME_PATH ?? (await onPath());
  if (executablePath) {
    return chromium.launch({ executablePath, headless: true });
  }
  return chromium.launch({ channel: "chrome", headless: true }).catch((cause) => {
    throw new Error("No Chrome or Chromium was found; set CHROME_PATH to its executable", {
      cause,
    });
  });
}
