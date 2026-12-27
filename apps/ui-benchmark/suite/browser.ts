import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import type { BrowserSample } from "./types.js";

const candidates = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter((value): value is string => typeof value === "string" && value.length > 0);

export async function launchBrowser(): Promise<Browser> {
  const executablePath = candidates.find((path) => existsSync(path));
  return await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
}

interface ResourceSizes {
  htmlBytes: number;
  scriptBytes: number;
  styleBytes: number;
  transferBytes: number;
  requests: number;
}

async function installObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = window as Window & { __benchLcp?: number; __benchFcp?: number };
    store.__benchLcp = 0;
    store.__benchFcp = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === "first-contentful-paint") {
            store.__benchFcp = entry.startTime;
          }
        }
      }).observe({ type: "paint", buffered: true } as PerformanceObserverInit);
    } catch {
      // paint observer unavailable
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          store.__benchLcp = entry.startTime;
        }
      }).observe({
        type: "largest-contentful-paint",
        buffered: true,
      } as unknown as PerformanceObserverInit);
    } catch {
      // LCP observer unavailable
    }
  });
}

async function measureBrowser(browser: Browser, port: number): Promise<BrowserSample> {
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const pending: Promise<void>[] = [];
  const sizes: ResourceSizes = {
    htmlBytes: 0,
    scriptBytes: 0,
    styleBytes: 0,
    transferBytes: 0,
    requests: 0,
  };
  page.on("response", (response) => {
    const type = response.request().resourceType();
    pending.push(
      response
        .body()
        .then((body) => {
          sizes.requests += 1;
          sizes.transferBytes += body.length;
          if (type === "document") {
            sizes.htmlBytes += body.length;
          } else if (type === "script") {
            sizes.scriptBytes += body.length;
          } else if (type === "stylesheet") {
            sizes.styleBytes += body.length;
          }
        })
        .catch(() => undefined),
    );
  });
  await installObservers(page);
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load", timeout: 20_000 });
    const interactiveMs = await page.evaluate(async () => {
      const deepQuery = (root: Document | ShadowRoot, query: string): HTMLElement | null => {
        const direct = root.querySelector(query) as HTMLElement | null;
        if (direct) {
          return direct;
        }
        for (const element of root.querySelectorAll("*")) {
          if (element.shadowRoot) {
            const found = deepQuery(element.shadowRoot, query);
            if (found) {
              return found;
            }
          }
        }
        return null;
      };
      const button = deepQuery(document, ".layout-count") as HTMLButtonElement | null;
      if (!button) {
        return -1;
      }
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 8));
        if ((button.textContent ?? "").trim() !== "Layout: 0") {
          return performance.now();
        }
      }
      return -1;
    });
    await page.waitForTimeout(100);
    const paintMetrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      const observed = window as Window & { __benchLcp?: number; __benchFcp?: number };
      const fcp =
        observed.__benchFcp ||
        performance.getEntriesByName("first-contentful-paint")[0]?.startTime ||
        0;
      const lcp = observed.__benchLcp || fcp;
      return {
        ttfbMs: nav ? nav.responseStart - nav.startTime : 0,
        fcpMs: fcp,
        lcpMs: lcp,
      };
    });
    const metrics = { ...paintMetrics, interactiveMs };
    const navStart = await page.evaluate(() => performance.now());
    await page.locator(".nav-users").click();
    await page.locator(".users-page h1").waitFor({ state: "visible", timeout: 10_000 });
    const navEnd = await page.evaluate(() => performance.now());
    await page.waitForTimeout(50);
    await Promise.all(pending);
    const pageSizes = { ...sizes };
    await page.goto(`http://127.0.0.1:${port}/action`, { waitUntil: "load", timeout: 20_000 });
    const actionMs = await page.evaluate(async () => {
      const deepQuery = (root: Document | ShadowRoot, query: string): HTMLElement | null => {
        const direct = root.querySelector(query) as HTMLElement | null;
        if (direct) {
          return direct;
        }
        for (const element of root.querySelectorAll("*")) {
          if (element.shadowRoot) {
            const found = deepQuery(element.shadowRoot, query);
            if (found) {
              return found;
            }
          }
        }
        return null;
      };
      const layoutButton = deepQuery(document, ".layout-count") as HTMLButtonElement | null;
      const increment = deepQuery(document, ".increment") as HTMLButtonElement | null;
      const count = deepQuery(document, ".count") as HTMLElement | null;
      if (!layoutButton || !increment || !count) {
        return -1;
      }
      const hydrateDeadline = performance.now() + 5000;
      while (performance.now() < hydrateDeadline) {
        layoutButton.click();
        await new Promise((resolve) => setTimeout(resolve, 8));
        if ((layoutButton.textContent ?? "").trim() !== "Layout: 0") {
          break;
        }
      }
      const before = (count.textContent ?? "").trim();
      const startedAt = performance.now();
      increment.click();
      const deadline = startedAt + 5000;
      while (performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        if ((count.textContent ?? "").trim() !== before) {
          return performance.now() - startedAt;
        }
      }
      return -1;
    });
    return {
      ...metrics,
      actionMs,
      htmlBytes: pageSizes.htmlBytes,
      scriptBytes: pageSizes.scriptBytes,
      styleBytes: pageSizes.styleBytes,
      transferBytes: pageSizes.transferBytes,
      requests: pageSizes.requests,
      navigationMs: Math.max(0, navEnd - navStart),
    };
  } finally {
    await context.close();
  }
}

export async function measureBrowserSamples(
  browser: Browser,
  port: number,
  runs: number,
): Promise<BrowserSample[]> {
  const samples: BrowserSample[] = [];
  for (let index = 0; index < runs; index += 1) {
    samples.push(await measureBrowser(browser, port));
  }
  return samples;
}
