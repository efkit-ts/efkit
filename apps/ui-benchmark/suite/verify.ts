import type { Browser } from "playwright-core";
import type { RunningServer } from "./server.js";
import type { FeatureResult } from "./types.js";
import { get, streamProbe } from "./http.js";

const check = (name: string, pass: boolean, detail: string): FeatureResult => ({
  name,
  pass,
  detail,
});

function htmlCheck(body: string, required: readonly string[], forbidden: readonly string[] = []) {
  // Renderers insert hydration markers between text nodes; compare the visible markup instead.
  const visible = body.replace(/<!--[\s\S]*?-->/g, "");
  const missing = required.filter((part) => !visible.includes(part));
  const unexpected = forbidden.filter((part) => visible.includes(part));
  return { pass: missing.length === 0 && unexpected.length === 0, missing, unexpected };
}

export async function verifyServer(server: RunningServer): Promise<FeatureResult[]> {
  const { port, spec } = server;
  const results: FeatureResult[] = [];

  const home = await get(port, "/");
  const homeText = home.body.toString("utf8");
  const homeResult = htmlCheck(homeText, [
    `data-framework="${spec.id}"`,
    "app-shell",
    "site-header",
    "home-page",
    "Visitors: 1234",
    "<title>Efkit UI Benchmark</title>",
  ]);
  const homeHead = homeText.toLowerCase();
  const headOk = homeHead.includes("charset=") && homeHead.includes('name="viewport"');
  results.push(
    check(
      "SSR home: root layout, page data, title",
      home.status === 200 && homeResult.pass && headOk,
      `status=${home.status} bytes=${home.bytes} head=${headOk} missing=${JSON.stringify(homeResult.missing)} unexpected=${JSON.stringify(homeResult.unexpected)}`,
    ),
  );

  const users = await get(port, "/users?filter=London");
  const usersText = users.body.toString("utf8");
  const userLinks = usersText.split('class="user-link"').length - 1;
  const usersResult = htmlCheck(
    usersText,
    [
      "app-shell",
      "users-layout",
      'data-section="Users"',
      "users-page",
      "filter-value",
      "London",
      "Ada Lovelace",
      "Alan Turing",
      "Tim Berners-Lee",
    ],
    ["Grace Hopper"],
  );
  results.push(
    check(
      "SSR users: nested layouts, query filter, data load",
      users.status === 200 && usersResult.pass && userLinks === 3,
      `status=${users.status} userLinks=${userLinks} missing=${JSON.stringify(usersResult.missing)} unexpected=${JSON.stringify(usersResult.unexpected)}`,
    ),
  );

  const detail = await get(port, "/users/2");
  const detailText = detail.body.toString("utf8");
  const detailResult = htmlCheck(detailText, [
    "app-shell",
    "users-layout",
    "user-page",
    "user-name",
    "Alan Turing",
    "user-city",
    "London",
    "back-link",
  ]);
  results.push(
    check(
      "SSR user detail: dynamic route params",
      detail.status === 200 && detailResult.pass,
      `status=${detail.status} missing=${JSON.stringify(detailResult.missing)} unexpected=${JSON.stringify(detailResult.unexpected)}`,
    ),
  );

  const notFound = await get(port, "/missing");
  const notFoundText = notFound.body.toString("utf8");
  const notFoundResult = htmlCheck(notFoundText, [
    "error-page",
    "error-status",
    "Error 404",
    "Not Found",
  ]);
  results.push(
    check(
      "404 error page with status",
      notFound.status === 404 && notFoundResult.pass,
      `status=${notFound.status} missing=${JSON.stringify(notFoundResult.missing)}`,
    ),
  );

  const failed = await get(port, "/error");
  results.push(
    check(
      "500 error response with status",
      failed.status === 500,
      `status=${failed.status} bytes=${failed.bytes}`,
    ),
  );

  const stream = await streamProbe(port, "/stream");
  const streaming =
    stream.status === 200 &&
    stream.body.includes("shell") &&
    stream.body.includes("ready") &&
    stream.shellBeforeLate &&
    stream.shellMs < 80 &&
    stream.completeMs >= 90;
  results.push(
    check(
      "Streaming: shell before 100ms late region",
      streaming,
      `status=${stream.status} firstByteMs=${stream.firstByteMs.toFixed(1)} shellMs=${stream.shellMs.toFixed(1)} completeMs=${stream.completeMs.toFixed(1)} chunks=${stream.chunks} shellBeforeLate=${stream.shellBeforeLate}`,
    ),
  );

  return results;
}

async function pollHydration(
  page: import("playwright-core").Page,
  selector: string,
): Promise<number> {
  return await page.evaluate(async (selector) => {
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
    const target = deepQuery(document, selector);
    if (!target) {
      return -1;
    }
    const test = (element: HTMLElement) => (element.textContent ?? "").trim() !== "Layout: 0";
    const deadline = performance.now() + 6000;
    while (performance.now() < deadline) {
      target.click();
      await new Promise((resolve) => setTimeout(resolve, 8));
      if (test(target)) {
        return performance.now();
      }
    }
    return -1;
  }, selector);
}

export async function verifyBrowser(
  browser: Browser,
  server: RunningServer,
): Promise<FeatureResult[]> {
  const results: FeatureResult[] = [];
  const base = `http://127.0.0.1:${server.port}`;

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(`${base}/action`, { waitUntil: "load", timeout: 20_000 });
      const hydrated = await pollHydration(page, ".layout-count");
      await page.evaluate(() => {
        (window as Window & { __benchMarker?: string }).__benchMarker = "alive";
      });
      await page.locator(".increment").click();
      await page.waitForFunction(
        () => {
          const deepQuery = (root: Document | ShadowRoot): Element | null => {
            const direct = root.querySelector(".count");
            if (direct) {
              return direct;
            }
            for (const element of root.querySelectorAll("*")) {
              if (element.shadowRoot) {
                const found = deepQuery(element.shadowRoot);
                if (found) {
                  return found;
                }
              }
            }
            return null;
          };
          return (deepQuery(document)?.textContent ?? "").trim() === "1";
        },
        undefined,
        { timeout: 5000 },
      );
      const countText = (await page.locator(".count").textContent())?.trim() ?? "";
      const marker = await page.evaluate(
        () => (window as Window & { __benchMarker?: string }).__benchMarker,
      );
      results.push(
        check(
          "Hydration + server action updates DOM without reload",
          hydrated > 0 && countText === "1" && marker === "alive",
          `hydrated=${hydrated.toFixed(1)}ms count=${countText} marker=${marker}`,
        ),
      );
      await page.reload({ waitUntil: "load", timeout: 20_000 });
      const reloadedCount = (await page.locator(".count").textContent())?.trim() ?? "";
      results.push(
        check(
          "Server action persists server state across reload",
          reloadedCount === "1",
          `reloaded count=${reloadedCount}`,
        ),
      );
    } catch (error) {
      results.push(
        check(
          "Hydration + server action updates DOM without reload",
          false,
          error instanceof Error ? error.message : String(error),
        ),
      );
    } finally {
      await context.close();
    }
  } catch (error) {
    results.push(
      check(
        "Server action browser suite",
        false,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto(`${base}/`, { waitUntil: "load", timeout: 20_000 });
      const hydrated = await pollHydration(page, ".layout-count");
      await page.evaluate(() => {
        (window as Window & { __benchNav?: string }).__benchNav = "alive";
      });
      await page.locator(".nav-users").click();
      await page.locator(".users-page h1").waitFor({ state: "visible", timeout: 10_000 });
      const afterUsers = {
        url: new URL(page.url()).pathname,
        layout: (await page.locator(".layout-count").textContent())?.trim() ?? "",
        marker: await page.evaluate(() => (window as Window & { __benchNav?: string }).__benchNav),
      };
      await page.locator(".user-link").first().click();
      await page.locator(".user-page .user-name").waitFor({ state: "visible", timeout: 10_000 });
      const afterDetail = {
        url: new URL(page.url()).pathname,
        layout: (await page.locator(".layout-count").textContent())?.trim() ?? "",
      };
      results.push(
        check(
          "Client navigation retains layout state",
          hydrated > 0 &&
            afterUsers.url === "/users" &&
            afterUsers.layout === "Layout: 1" &&
            afterUsers.marker === "alive" &&
            afterDetail.url === "/users/1" &&
            afterDetail.layout === "Layout: 1",
          `hydrated=${hydrated.toFixed(1)}ms users=${JSON.stringify(afterUsers)} detail=${JSON.stringify(afterDetail)}`,
        ),
      );
    } catch (error) {
      results.push(
        check(
          "Client navigation retains layout state",
          false,
          error instanceof Error ? error.message : String(error),
        ),
      );
    } finally {
      await context.close();
    }
  } catch (error) {
    results.push(
      check(
        "Client navigation browser suite",
        false,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      const response = await page.goto(`${base}/error`, { waitUntil: "load", timeout: 20_000 });
      await page
        .locator(".error-page .error-status")
        .waitFor({ state: "visible", timeout: 10_000 });
      const statusText =
        (await page.locator(".error-page .error-status").textContent())?.trim() ?? "";
      const messageText =
        (await page.locator(".error-page .error-message").textContent())?.trim() ?? "";
      results.push(
        check(
          "500 error page renders status and message",
          response?.status() === 500 &&
            statusText.includes("500") &&
            messageText.includes("Server Error"),
          `status=${response?.status()} statusText=${JSON.stringify(statusText)} message=${JSON.stringify(messageText)}`,
        ),
      );
    } catch (error) {
      results.push(
        check(
          "500 error page renders status and message",
          false,
          error instanceof Error ? error.message : String(error),
        ),
      );
    } finally {
      await context.close();
    }
  } catch (error) {
    results.push(
      check(
        "500 error page browser suite",
        false,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }

  return results;
}
