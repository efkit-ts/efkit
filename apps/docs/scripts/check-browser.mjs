import axe from "axe-core";
import assert from "node:assert/strict";
import { join } from "node:path";
import { launchBrowser } from "./launch-browser.mjs";
import { serveDist } from "./serve-dist.mjs";

const desktop = { width: 1280, height: 800 };
const httpTutorial = "/get-started/first-http/";
const themes = ["light", "dark"];

function themeSwitch(page, checked) {
  return page.getByRole("switch", { name: "Dark mode", checked }).first();
}

async function setTheme(page, theme) {
  const toggle = themeSwitch(page);
  const checked = String(theme === "dark");
  if ((await toggle.getAttribute("aria-checked")) !== checked) {
    await toggle.click();
  }
  await page.locator(`html[data-theme="${theme}"]`).waitFor();
}

async function screenshot(page, name) {
  if (process.env.DOCS_SCREENSHOTS_DIR) {
    await page.screenshot({ path: join(process.env.DOCS_SCREENSHOTS_DIR, `docs-${name}.png`) });
  }
}

async function checkInitialThemes(browser, url) {
  const saved = await browser.newPage({ colorScheme: "light" });
  await saved.addInitScript(() => localStorage.setItem("starlight-theme", "dark"));
  await saved.route("**/_astro/*.js", (route) => route.abort());
  await saved.goto(url);
  assert.equal(await saved.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(await saved.getByRole("switch", { name: "Dark mode" }).count(), 0);
  await saved.close();

  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    window.matchMedia = undefined;
  });
  await fallback.goto(url);
  assert.equal(await fallback.locator("html").getAttribute("data-theme"), "light");
  await fallback.close();
}

async function checkThemePersistence(page, url) {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(url);
  await themeSwitch(page, true).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "Skip to content");

  await themeSwitch(page, true).focus();
  await page.keyboard.press("Space");
  await themeSwitch(page, false).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await page.reload();
  await themeSwitch(page, false).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
}

async function checkSearch(page) {
  const github = page.getByRole("link", { name: "View on GitHub", exact: true });
  await github.getByText("View on GitHub").waitFor();
  assert.equal(await github.getAttribute("href"), "https://github.com/efkit-ts/efkit");

  await page.setViewportSize({ width: 828, height: 800 });
  await github.getByText("View on GitHub").waitFor({ state: "hidden" });
  await github.locator("svg").waitFor();
  const search = page.getByRole("button", { name: "Search", exact: true });
  await search.locator(":scope > span").waitFor();
  await search.locator(":scope > kbd").waitFor();
  assert.ok(
    await search.evaluate((button) => button.scrollWidth <= button.clientWidth),
    "Search label or shortcut is clipped",
  );
  const searchBox = await search.boundingBox();
  const githubBox = await github.boundingBox();
  assert.ok(
    searchBox && githubBox && searchBox.x + searchBox.width <= githubBox.x,
    "Search overlaps the GitHub link",
  );

  await search.click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator(".pagefind-ui__search-input").fill("serviceKey");
  await dialog
    .getByRole("link", { name: /serviceKey/i })
    .and(dialog.locator('a[href*="/api/"]'))
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize(desktop);
}

async function checkNavigation(page, url) {
  const sections = page.locator('header nav[aria-label="Site sections"]');
  const extensions = sections.getByRole("link", { name: "Extensions" });
  await extensions.click();
  await page.waitForURL(`${url}/extensions/`);
  assert.equal(await extensions.getAttribute("aria-current"), "true");

  await page.goto(`${url}/capabilities/databases/`);
  await page.waitForURL(`${url}/extensions/databases/`);
  await page.getByRole("heading", { name: "Databases", level: 1 }).waitFor();

  await page.goto(`${url}/ui/http/`);
  const currentPage = page.locator('#starlight__sidebar a[aria-current="page"]');
  assert.equal((await currentPage.textContent()).trim(), "HTTP client");
}

async function checkVersionMenu(page, url) {
  const home = await page.request.get(url);
  const html = await home.text();
  await page.route(`${url}/v3/`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.route(`${url}/versions.json`, (route) =>
    route.fulfill({
      json: {
        schema: 1,
        versions: [
          { slug: "v3", version: "3.0.0", channel: "latest", pages: [""] },
          { slug: "v4-alpha", version: "4.0.0-alpha.1", channel: "alpha", pages: [""] },
        ],
      },
    }),
  );
  await page.goto(`${url}/v3/`);
  const trigger = page.getByRole("button", { name: "Documentation version" });
  await trigger.waitFor();
  await trigger.click();
  const options = page.locator(".docs-version-option");
  await options.first().waitFor();
  assert.deepEqual(
    await options.evaluateAll((items) =>
      items.map((item) => [
        item.getAttribute("href"),
        item.querySelector(".docs-version-channel")?.textContent,
        item.getAttribute("aria-current"),
      ]),
    ),
    [
      ["/v4-alpha/", "alpha", null],
      ["/v3/", "latest", "page"],
    ],
  );
  await page.keyboard.press("Escape");
}

async function assertNoPageOverflow(page) {
  const { scrollWidth, clientWidth } = await page.locator("html").evaluate(async (root) => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
  });
  assert.ok(
    scrollWidth <= clientWidth,
    `${new URL(page.url()).pathname} overflows on mobile (${scrollWidth} > ${clientWidth})`,
  );
}

async function checkMobile(page, url) {
  await page.setViewportSize({ width: 375, height: 812 });
  await assertNoPageOverflow(page);
  assert.equal(
    await page.locator("html").evaluate((root) => getComputedStyle(root).scrollBehavior),
    "auto",
  );

  const github = page.getByRole("link", { name: "View on GitHub", exact: true });
  await github.locator("svg").waitFor();
  await github.getByText("View on GitHub").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Menu" }).click();
  const mobileSections = page.locator('#starlight__sidebar nav[aria-label="Site sections"]');
  const references = mobileSections.getByRole("link", { name: "API References" });
  await references.waitFor();
  await screenshot(page, "mobile");
  await references.click();
  await page.waitForURL(`${url}/reference/packages/`);
  await assertNoPageOverflow(page);

  await page.goto(`${url}${httpTutorial}`);
  await assertNoPageOverflow(page);
  const code = page.locator('pre[data-language="ts"]').first();
  await code.focus();
  assert.ok(await code.evaluate((element) => element === document.activeElement));
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((element) => element.scrollLeft > 0, await code.elementHandle());
  await page.setViewportSize(desktop);
}

async function checkClipboard(page, url) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: url });
  const frame = page.locator(".expressive-code .frame").first();
  const copy = frame.locator(".copy button");
  const expected = (await copy.getAttribute("data-code")).replaceAll("\x7f", "\n");
  assert.ok(expected, "The clipboard example has no source text");
  await frame.hover();
  await copy.click();
  await page.waitForFunction(
    (text) => navigator.clipboard.readText().then((value) => value === text),
    expected,
  );
}

async function assertAccessibility(page, theme, figure) {
  const violations = await page.evaluate(async (selector) => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((transition) => transition.finished),
    );
    const results = await globalThis.axe.run(selector ?? document, {
      runOnly: selector
        ? { type: "rule", values: ["color-contrast"] }
        : { type: "tag", values: ["wcag2a", "wcag2aa"] },
    });
    return results.violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map((node) => node.target),
    }));
  }, figure);
  const path = new URL(page.url()).pathname;
  assert.deepEqual(violations, [], `${path} accessibility violations in ${theme} theme`);
}

async function checkThemedPages(page, url) {
  for (const [path, figure] of [
    ["/", null],
    [httpTutorial, null],
    ["/fundamentals/effect/", "figure.building-blocks"],
    ["/fundamentals/lifecycle/", "figure.lifecycle"],
  ]) {
    await page.goto(`${url}${path}`);
    const syntaxColors = [];
    await page.addScriptTag({ content: axe.source });
    for (const theme of themes) {
      await setTheme(page, theme);
      await assertAccessibility(page, theme, figure);
      if (path === "/") {
        await screenshot(page, theme);
      }
      if (path === httpTutorial) {
        const colors = await page
          .locator('pre[data-language="ts"]')
          .first()
          .locator("span")
          .evaluateAll((tokens) => [
            ...new Set(tokens.map((token) => getComputedStyle(token).color)),
          ]);
        assert.ok(colors.length > 1, `Code is not highlighted in ${theme} theme`);
        syntaxColors.push(colors);
      }
    }
    if (path === httpTutorial) {
      assert.notDeepEqual(
        syntaxColors[0],
        syntaxColors[1],
        "Code highlighting must follow the site theme",
      );
    }
  }
}

async function expectSelected(groups, name, minimum = 1) {
  assert.ok((await groups.count()) >= minimum, `Missing synchronized ${name} tabs`);
  await Promise.all(
    (await groups.all()).map((group) =>
      group.getByRole("tab", { name, exact: true, selected: true }).waitFor(),
    ),
  );
}

async function checkRuntimeTabs(page, url) {
  const runtime = page.locator('starlight-tabs[data-sync-key="efkit-code-runtime"]');
  await page.goto(`${url}/get-started/installation/`);
  await runtime.first().getByRole("tab", { name: "Node", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expectSelected(runtime, "Bun");

  await page.goto(`${url}/get-started/first-application/`);
  await expectSelected(runtime, "Bun", 2);
  const tabFrame = page.locator(".code-tabs-with-file").first();
  assert.match(await tabFrame.getByRole("tabpanel").textContent(), /BunRuntime/);
  await runtime.last().getByRole("tab", { name: "Node", exact: true }).click();
  await expectSelected(runtime, "Node", 2);
  await page.setViewportSize({ width: 320, height: 800 });
  await assertNoPageOverflow(page);
  const filename = await tabFrame.locator(".code-tabs-filename").boundingBox();
  const firstTab = await tabFrame.getByRole("tab").first().boundingBox();
  assert.ok(
    filename && firstTab && filename.x + filename.width <= firstTab.x,
    "Filename overlaps runtime tabs",
  );
  await page.setViewportSize(desktop);
}

async function checkRendererTabs(page, url) {
  await page.goto(`${url}/ui/getting-started/`);
  const renderer = page.locator('starlight-tabs[data-sync-key="efkit-code-renderer"]');
  await renderer.first().getByRole("tab", { name: "React", exact: true }).click();
  await expectSelected(renderer, "React", 2);
  assert.match(await renderer.last().getByRole("tabpanel").textContent(), /ReactUiPlatform/);
  const runtime = page.locator('starlight-tabs[data-sync-key="efkit-code-runtime"]');
  await expectSelected(runtime, "Node");
  await runtime.last().getByRole("tab", { name: "Bun", exact: true }).click();
  await expectSelected(renderer, "React", 2);
}

const server = await serveDist("dist");
let browser;
try {
  browser = await launchBrowser();
  await checkInitialThemes(browser, server.url);
  const page = await browser.newPage({ viewport: desktop, reducedMotion: "reduce" });
  await checkThemePersistence(page, server.url);
  await checkSearch(page);
  await checkNavigation(page, server.url);
  await checkVersionMenu(page, server.url);
  await checkMobile(page, server.url);
  await checkClipboard(page, server.url);
  await checkThemedPages(page, server.url);
  await checkRuntimeTabs(page, server.url);
  await checkRendererTabs(page, server.url);
  console.log(
    "Verified navigation, search, responsive layout, themes, code examples, and accessibility.",
  );
} finally {
  if (browser) {
    await browser.close();
  }
  await server.close();
}
