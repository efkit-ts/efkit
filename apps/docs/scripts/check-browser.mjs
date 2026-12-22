import axe from "axe-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { launchBrowser } from "./launch-browser.mjs";
import { serveDist } from "./serve-dist.mjs";

const canonicalLogo = await readFile(new URL("../public/logo.svg", import.meta.url), "utf8");
const server = await serveDist("dist");

let browser;

async function setTheme(page, theme) {
  await page.waitForFunction(() => {
    const control = document.querySelector('[role="switch"][aria-label="Dark mode"]');
    if (!control || control.closest("astro-island")?.hasAttribute("ssr")) {
      return false;
    }
    const stored = localStorage.getItem("starlight-theme");
    if (stored === "light" || stored === "dark") {
      return (
        document.documentElement.dataset.theme === stored &&
        control.getAttribute("aria-checked") === String(stored === "dark")
      );
    }
    const theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return (
      document.documentElement.dataset.theme === theme &&
      control.getAttribute("aria-checked") === String(theme === "dark")
    );
  });
  if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
    await page.getByRole("switch", { name: "Dark mode" }).first().click();
  }
  assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
}

async function assertSurfaceColors(page, theme) {
  const expected = theme === "dark" ? "rgb(15, 23, 42)" : "rgb(255, 255, 255)";
  const result = await page.waitForFunction((expected) => {
    const selectors = ["body", "header.header", "#starlight__sidebar", "main"];
    if (document.querySelector(".expressive-code pre")) {
      selectors.push(".expressive-code pre", ".expressive-code .frame .header");
    }
    const surfaces = selectors.map((selector) => {
      let element = document.querySelector(selector);
      if (!element) {
        throw new Error(`Missing surface: ${selector}`);
      }
      while (element) {
        const color = getComputedStyle(element).backgroundColor;
        if (color !== "rgba(0, 0, 0, 0)") {
          return { selector, color };
        }
        element = element.parentElement;
      }
      throw new Error(`No opaque background: ${selector}`);
    });
    return surfaces.every(({ color }) => color === expected) ? surfaces : false;
  }, expected);
  const surfaces = await result.jsonValue();
  await result.dispose();
  for (const { selector, color } of surfaces) {
    assert.equal(color, expected, `${selector} must use the ${theme} background`);
  }
}

async function assertFigureContrast(page, selector) {
  const root = page.locator("html");
  const originalTheme = await root.getAttribute("data-theme");
  assert.ok(originalTheme);
  await page.addScriptTag({ content: axe.source });
  for (const theme of ["light", "dark"]) {
    await root.evaluate((element, value) => (element.dataset.theme = value), theme);
    const violations = await page.locator(selector).evaluate(async (element) => {
      const results = await globalThis.axe.run(element, {
        runOnly: { type: "rule", values: ["color-contrast"] },
      });
      return results.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map((node) => node.target),
      }));
    });
    assert.deepEqual(violations, [], `${selector} contrast violations in ${theme} theme`);
  }
  await root.evaluate((element, value) => (element.dataset.theme = value), originalTheme);
}

async function assertHighlightedCode(page, theme) {
  const result = await page.waitForFunction((selected) => {
    const blocks = [...document.querySelectorAll("pre[data-language]")].filter(
      (block) => block.dataset.language !== "text",
    );
    if (blocks.length === 0) {
      return false;
    }
    const probe = document.createElement("span");
    probe.style.transitionProperty = "none";
    const colors = new Map();
    document.body.append(probe);
    try {
      for (const block of blocks) {
        const tokens = block.querySelectorAll('span[style^="--0:"]');
        if (tokens.length === 0) {
          return false;
        }
        for (const token of tokens) {
          const value = token.style.getPropertyValue(selected === "dark" ? "--0" : "--1").trim();
          if (!value) {
            continue;
          }
          if (!colors.has(value)) {
            probe.style.color = value;
            colors.set(value, getComputedStyle(probe).color);
          }
          if (getComputedStyle(token).color !== colors.get(value)) {
            return false;
          }
        }
      }
      return true;
    } finally {
      probe.remove();
    }
  }, theme);
  assert.ok(await result.jsonValue());
  await result.dispose();
}

try {
  browser = await launchBrowser();
  const beforeHydration = await browser.newPage();
  await beforeHydration.addInitScript(() => {
    localStorage.setItem("starlight-theme", "dark");
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      if (query === "(prefers-color-scheme: dark)") {
        throw new Error("System theme must not be checked when a preference exists");
      }
      return original(query);
    };
  });
  await beforeHydration.route("**/_astro/*.js", (route) => route.abort());
  await beforeHydration.goto(server.url);
  assert.equal(await beforeHydration.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(
    await beforeHydration
      .locator(".theme-toggle")
      .first()
      .evaluate((element) => getComputedStyle(element).visibility),
    "hidden",
  );
  await beforeHydration.close();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(server.url);
  const themeSwitch = page.getByRole("switch", { name: "Dark mode" }).first();
  await page.getByRole("switch", { name: "Dark mode", checked: true }).first().waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(await page.evaluate(() => localStorage.getItem("starlight-theme")), "dark");
  assert.equal(await page.getByRole("button", { name: "Use system theme" }).count(), 0);

  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await page.getByRole("switch", { name: "Dark mode", checked: true }).first().waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");

  await themeSwitch.focus();
  await page.keyboard.press("Space");
  assert.equal(
    await themeSwitch.evaluate((element) => getComputedStyle(element).outlineStyle),
    "none",
  );
  await page.waitForFunction(
    () =>
      [
        ...document.querySelectorAll(
          '[role="switch"][aria-label="Dark mode"][aria-checked="false"]',
        ),
      ].length === 2,
  );
  assert.equal(await page.evaluate(() => localStorage.getItem("starlight-theme")), "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await themeSwitch.getAttribute("aria-checked"), "false");

  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    window.matchMedia = undefined;
  });
  await fallback.goto(server.url);
  await fallback.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await fallback.locator("html").getAttribute("data-theme"), "light");
  await fallback.close();

  const database = await browser.newPage();
  await database.goto(`${server.url}/capabilities/databases/`);
  await database.waitForURL("**/extensions/databases/");
  assert.equal(await database.getByRole("heading", { name: "Databases", level: 1 }).count(), 1);
  assert.equal(
    await database
      .locator('header.header nav[aria-label="Site sections"]')
      .getByRole("link", { name: "Extensions" })
      .getAttribute("aria-current"),
    "true",
  );
  await database.close();

  const top = page.locator("#starlight__sidebar .top-level");
  assert.equal(await top.locator(":scope > li > a[data-nav-icon]").count(), 5);
  assert.equal(await top.locator("[data-api-package]").count(), 0);
  assert.equal(await top.locator("details, summary").count(), 0);
  assert.equal(await top.locator("[data-api-symbol]").count(), 0);
  assert.equal(
    await top
      .locator("a[data-nav-end]")
      .evaluate((element) => getComputedStyle(element.parentElement).borderBottomStyle),
    "solid",
  );
  const sections = page.locator('header.header nav[aria-label="Site sections"]');
  assert.equal(
    await sections.getByRole("link", { name: "Documentation" }).getAttribute("aria-current"),
    "true",
  );
  assert.equal(
    await sections.getByRole("link", { name: "Extensions" }).getAttribute("aria-current"),
    null,
  );
  assert.equal(
    await sections.getByRole("link", { name: "API References" }).getAttribute("aria-current"),
    null,
  );
  const title = await page.locator("header.header .title-wrapper").boundingBox();
  const documentation = await sections.getByRole("link", { name: "Documentation" }).boundingBox();
  assert.ok(title && documentation);
  const navigationGap = documentation.x - (title.x + title.width);
  assert.ok(navigationGap >= 23 && navigationGap <= 25, "The nav must sit 24px from the logo");
  assert.deepEqual(
    await sections
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => getComputedStyle(link).fontWeight)),
    ["500", "500", "500", "500"],
  );
  const fontSize = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => getComputedStyle(element).fontSize);
  assert.equal(await fontSize("#starlight__sidebar .top-level a[data-nav-icon]"), "15px");
  assert.equal(await fontSize("starlight-toc a"), "15px");
  assert.equal(await fontSize(".header-search button[data-open-modal]"), "15px");
  const github = page.getByRole("link", { name: "View on GitHub", exact: true });
  assert.equal(await github.getAttribute("href"), "https://github.com/efkit-ts/efkit");
  assert.ok(await github.getByText("View on GitHub").isVisible());
  assert.ok(await github.locator("svg").isVisible());

  const search = await page.getByRole("button", { name: "Search", exact: true }).boundingBox();
  const rightGroup = await page.locator(".header .right-group").boundingBox();
  assert.equal(await page.locator("header.header [data-efkit-version-selector]").textContent(), "");
  assert.ok(search && rightGroup);
  assert.ok(Math.abs(search.width - 128) < 1, "The search box must be two-thirds of 192px");
  assert.ok(Math.abs(search.height - 32) < 1, "The search box height must stay unchanged");
  assert.ok(
    rightGroup.x - (search.x + search.width) < 32 && search.x > 1280 / 3,
    "The search box must align with the right-hand controls",
  );
  await page.setViewportSize({ width: 828, height: 800 });
  const compactSearch = page.getByRole("button", { name: "Search", exact: true });
  assert.ok(await github.locator("svg").isVisible());
  assert.equal(await github.getByText("View on GitHub").isVisible(), false);
  assert.ok(await compactSearch.locator(":scope > span").isVisible());
  assert.ok(await compactSearch.evaluate((button) => button.scrollWidth <= button.clientWidth));
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.equal(
    await page.getByRole("heading", { name: "Introduction", exact: true, level: 1 }).count(),
    1,
  );
  const headings = await page.evaluate(() => {
    const content = document.querySelector("main .sl-markdown-content");
    const elements = Array.from({ length: 6 }, (_, index) =>
      document.createElement(`h${index + 1}`),
    );
    content.append(...elements);
    const sizes = elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    elements.forEach((element) => element.remove());
    return {
      body: Number.parseFloat(getComputedStyle(document.body).fontSize),
      title: Number.parseFloat(getComputedStyle(document.querySelector("main h1")).fontSize),
      sizes,
    };
  });
  assert.equal(headings.sizes[3], headings.body);
  assert.equal(headings.title, headings.sizes[0]);
  assert.ok(headings.sizes.every((size, index) => index === 0 || size < headings.sizes[index - 1]));
  assert.equal(await page.locator(".hero").count(), 0);
  assert.equal(
    (await page.locator('#starlight__sidebar a[aria-current="page"]').textContent())?.trim(),
    "Introduction",
  );
  assert.equal(
    await top
      .locator(':scope > li > a[data-nav-icon][aria-current="page"]')
      .evaluate((element) => getComputedStyle(element).fontWeight),
    "700",
  );
  assert.equal(
    await top
      .locator(":scope > li > a[data-nav-icon]:not([aria-current])")
      .first()
      .evaluate((element) => getComputedStyle(element).fontWeight),
    "400",
  );
  assert.equal(
    await page.locator('.pagination-links a[rel="next"]').getAttribute("href"),
    "/get-started/installation/",
  );
  const favicon = await page.locator('link[rel~="icon"]').first().getAttribute("href");
  assert.ok(favicon);
  assert.equal((await page.request.get(new URL(favicon, server.url).href)).status(), 200);
  const brandingFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('italic 400 1em "Geist Variable"');
    return {
      wordmarks: [...document.querySelectorAll(".site-title")].map((element) => {
        const style = getComputedStyle(element);
        return {
          family: style.fontFamily,
          weight: style.fontWeight,
          tracking: Number.parseFloat(style.letterSpacing) / Number.parseFloat(style.fontSize),
        };
      }),
      body: getComputedStyle(document.body).fontFamily,
      size: getComputedStyle(document.body).fontSize,
      variations: getComputedStyle(document.body).fontVariationSettings,
      features: getComputedStyle(document.body).fontFeatureSettings,
      monoFeatures: getComputedStyle(document.querySelector("code")).fontFeatureSettings,
      monoFamily: getComputedStyle(document.querySelector("code")).fontFamily,
      sansLoaded: [...document.fonts].some(
        (font) =>
          font.family.includes("Geist Variable") &&
          font.style === "normal" &&
          font.weight === "100 900" &&
          font.status === "loaded",
      ),
      sansItalicLoaded: [...document.fonts].some(
        (font) =>
          font.family.includes("Geist Variable") &&
          font.style === "italic" &&
          font.weight === "100 900" &&
          font.status === "loaded",
      ),
    };
  });
  assert.equal(brandingFonts.wordmarks.length, 1);
  for (const wordmark of brandingFonts.wordmarks) {
    assert.match(wordmark.family, /Geist Variable/);
    assert.equal(wordmark.weight, "700");
    assert.ok(Math.abs(wordmark.tracking + 0.06) < 0.002);
  }
  assert.match(brandingFonts.monoFamily, /Geist Mono Variable/);
  assert.match(brandingFonts.body, /Geist Variable/);
  assert.equal(brandingFonts.size, "16px");
  assert.equal(brandingFonts.variations, "normal");
  assert.equal(brandingFonts.sansLoaded, true, "The self-hosted Geist variable font did not load");
  assert.equal(brandingFonts.sansItalicLoaded, true, "The Geist variable italic font did not load");
  assert.equal(brandingFonts.features, "normal");
  assert.equal(brandingFonts.monoFeatures, "normal");
  const logo = await page.evaluate(async (source) => {
    const svg = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 920;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Cannot render logo for verification");
    }
    context.drawImage(image, 0, 0, 920, 920);
    return {
      text: svg.querySelectorAll("text").length,
      colors: [...svg.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")),
      seam: [2, 5, 10, 15, 18].map(
        (x) =>
          context.getImageData(Math.floor((x + 28) * 4), Math.floor((125.5 - 0.65 * x) * 4), 1, 1)
            .data[3],
      ),
    };
  }, canonicalLogo);
  assert.equal(logo.text, 0);
  assert.ok(logo.colors.includes("#2563eb"));
  assert.ok(logo.colors.includes("#60a5fa"));
  assert.ok(
    logo.seam.every((alpha) => alpha === 255),
    "The light fold must meet the upper ribbon",
  );

  const fundamentals = top.locator(":scope > li").filter({
    has: page.getByText("Fundamentals", { exact: true }),
  });
  const architecture = fundamentals.getByRole("link").first();
  assert.equal(await architecture.textContent(), "Architecture");
  await architecture.click();
  assert.equal(new URL(page.url()).pathname, "/fundamentals/effect/");
  const buildingBlocks = page.locator("main figure.building-blocks");
  await buildingBlocks.waitFor({ state: "visible" });
  assert.deepEqual(await buildingBlocks.locator("li strong").allTextContents(), [
    "Events",
    "Layers",
    "Adapters",
  ]);
  assert.match(await buildingBlocks.locator(".base").textContent(), /^Effect\b/);
  const blockBoxes = await buildingBlocks.locator(".blocks > li").all();
  const blockPositions = await Promise.all(blockBoxes.map((block) => block.boundingBox()));
  assert.ok(blockPositions.every((box) => box && Math.abs(box.y - blockPositions[0].y) < 1));
  const frame = buildingBlocks.locator(".block-frame");
  const framePosition = await frame.boundingBox();
  const basePosition = await frame.locator(".base").boundingBox();
  assert.ok(basePosition && Math.abs(basePosition.x - blockPositions[0].x) < 1);
  assert.ok(
    framePosition && basePosition.y + basePosition.height < framePosition.y + framePosition.height,
  );
  assert.ok(
    Math.abs(basePosition.x + basePosition.width - blockPositions[2].x - blockPositions[2].width) <
      1,
  );
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const styles = await buildingBlocks.locator(".blocks > li, .base").evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, radius: Number.parseFloat(style.borderRadius) };
      }),
    );
    assert.equal(new Set(styles.slice(0, 3).map((style) => style.background)).size, 3);
    assert.ok(styles.every((style) => style.radius > 0));
  }
  await assertFigureContrast(page, "figure.building-blocks");

  await sections.getByRole("link", { name: "Extensions" }).click();
  assert.equal(new URL(page.url()).pathname, "/extensions/");
  assert.equal(
    await sections.getByRole("link", { name: "Extensions" }).getAttribute("aria-current"),
    "true",
  );
  await sections.getByRole("link", { name: "API References" }).click();
  assert.equal(new URL(page.url()).pathname, "/reference/packages/");
  assert.equal(
    await sections.getByRole("link", { name: "API References" }).getAttribute("aria-current"),
    "true",
  );
  assert.equal(await page.locator('#starlight__sidebar .top-level a[href="/"]').count(), 0);
  assert.equal(
    await page
      .locator("#starlight__sidebar .top-level.api-nav .group-label")
      .first()
      .evaluate((element) => getComputedStyle(element).fontWeight),
    "700",
  );
  await page.locator('a[data-api-package][href="/api/core/"]').click();
  assert.equal(new URL(page.url()).pathname, "/api/core/");
  assert.equal(
    await page
      .locator('#starlight__sidebar a[href="/api/core/classes/configservice/"]')
      .filter({ hasText: "SettingsService" })
      .count(),
    1,
  );
  assert.equal(
    await page.locator('#starlight__sidebar a[href="/api/core/functions/servicekey/"]').count(),
    1,
  );
  assert.equal(
    await page
      .locator('#starlight__sidebar a[href="/api/core--contracts/classes/dicontainer/"]')
      .count(),
    0,
  );
  await page.locator('a[data-api-package][href="/api/core--contracts/"]').click();
  assert.equal(new URL(page.url()).pathname, "/api/core--contracts/");
  assert.equal(
    await page
      .locator('#starlight__sidebar a[href="/api/core--contracts/classes/dicontainer/"]')
      .count(),
    1,
  );
  assert.equal(
    await page.locator('#starlight__sidebar a[href="/api/core/functions/servicekey/"]').count(),
    0,
  );
  for (const [path, name] of [
    ["api/core/functions/servicekey", "serviceKey"],
    ["api/core--contracts/classes/lifecyclerunner", "LifecycleRunner"],
    ["api/core--extension/interfaces/adapter", "Adapter"],
    ["api/core--runtime/functions/snapshotconfig", "snapshotConfig"],
    ["api/app/functions/createapplication", "createApplication"],
  ]) {
    await page.goto(`${server.url}/${path}/`);
    assert.equal(await page.getByRole("heading", { name, exact: true, level: 1 }).count(), 1);
    if (name === "serviceKey") {
      const current = page.locator('#starlight__sidebar a[aria-current="page"]');
      assert.equal(await current.getAttribute("data-api-symbol"), "F");
      assert.equal(
        await current.evaluate((element) => getComputedStyle(element).fontWeight),
        "400",
      );
      assert.equal(await page.locator("#starlight__sidebar .top-level.api-nav").count(), 1);
      assert.ok(
        (await page.getByRole("heading", { name: "Call Signature", level: 2 }).count()) > 1,
      );
      assert.match(
        await page.getByRole("link", { name: "Class", exact: true }).first().getAttribute("href"),
        /type-aliases\/class/,
      );
    }
  }
  await page.goto(`${server.url}/api/core--contracts/interfaces/modulecontext/`);
  const signature = page.locator("main blockquote p").filter({ hasText: "uses:" }).first();
  assert.equal(
    (await signature.textContent()).trim(),
    "readonly uses: readonly (ModuleUse<Options> & object)[]",
  );
  assert.equal(await signature.locator('a[href$="/moduleuse/"]').count(), 1);
  const generic = await signature.evaluate((element) => {
    const option = [...element.querySelectorAll("code")].find(
      (item) => item.textContent === "Options",
    );
    const before = option.previousSibling;
    const after = option.nextSibling;
    const char = (node, index) => {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      return range.getBoundingClientRect();
    };
    const optionRange = document.createRange();
    optionRange.selectNodeContents(option);
    const text = optionRange.getBoundingClientRect();
    return {
      family: getComputedStyle(element).fontFamily,
      size: getComputedStyle(element).fontSize,
      optionSize: getComputedStyle(option).fontSize,
      leftGap: text.left - char(before, before.textContent.lastIndexOf("<")).right,
      rightGap: char(after, after.textContent.indexOf(">")).left - text.right,
    };
  });
  assert.match(generic.family, /Geist Mono Variable/);
  assert.equal(generic.size, generic.optionSize);
  assert.ok(Math.abs(generic.leftGap) < 1 && Math.abs(generic.rightGap) < 1);
  assert.equal(await page.getByRole("heading", { name: "I", exact: true }).count(), 0);
  assert.equal(
    await page
      .locator("main p")
      .filter({ hasText: /^Options = unknown$/ })
      .count(),
    1,
  );
  await page.goto(`${server.url}/api/core--contracts/interfaces/applicationcontext/`);
  const parameterTypes = page.locator("main .sl-markdown-content > p > code");
  assert.equal(await parameterTypes.filter({ hasText: /^Key<I, S>$/ }).count(), 1);
  assert.match(
    await parameterTypes
      .filter({ hasText: /^Token<T>$/ })
      .getByRole("link", { name: "Token", exact: true })
      .getAttribute("href"),
    /\/type-aliases\/token\/$/,
  );
  assert.equal(
    await page
      .getByText("The identifier type that distinguishes the service in the Effect context.")
      .count(),
    1,
  );
  assert.equal(await parameterTypes.filter({ hasText: /^I$/ }).count(), 0);
  await page.goto(`${server.url}/api/http/classes/bodyparser/`);
  assert.equal(
    await page
      .locator("main blockquote p")
      .filter({
        hasText: /^abstract parse\(request: HttpServerRequest\): Effect<unknown, unknown>$/,
      })
      .count(),
    1,
  );
  assert.equal(
    await page
      .locator("main .sl-markdown-content > p > code")
      .filter({ hasText: /^Effect<unknown, unknown>$/ })
      .count(),
    1,
  );
  await page.goto(`${server.url}/artifacts/greeter/`);
  assert.match(await page.locator("pre code").first().textContent(), /rpc SayHello/);
  await page.goto(`${server.url}/artifacts/trpc/`);
  const trpc = JSON.parse(await page.locator("pre code").first().textContent());
  assert.equal(trpc.paths["/hello"].get.operationId, "hello");
  await page.goto(server.url);
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent?.trim()),
    "Skip to content",
  );

  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    await setTheme(page, theme);
    assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
    await assertSurfaceColors(page, theme);
    const palette = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.className = "bg-primary";
      document.body.append(probe);
      const primary = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const current = document.querySelector('#starlight__sidebar a[aria-current="page"]');
      const icon = document.querySelector("#starlight__sidebar a[data-nav-icon]");
      const link = document.querySelector("main .sl-markdown-content a");
      const section = document.querySelector(
        'header nav[aria-label="Site sections"] a[data-active]',
      );
      if (!current || !icon || !link || !section) {
        throw new Error("Missing primary-color test elements");
      }
      return {
        primary,
        icon: getComputedStyle(icon, "::before").backgroundColor,
        link: getComputedStyle(link).color,
        active: getComputedStyle(current).color,
        section: getComputedStyle(section).color,
        secondary: getComputedStyle(document.documentElement)
          .getPropertyValue("--sl-color-gray-2")
          .trim(),
        border: getComputedStyle(document.documentElement)
          .getPropertyValue("--sl-color-gray-5")
          .trim(),
        hairline: getComputedStyle(document.querySelector("#starlight__sidebar ul ul > li"))
          .borderInlineStartColor,
      };
    });
    const textAccent = theme === "light" ? "rgb(43, 107, 234)" : "rgb(96, 165, 250)";
    assert.equal(palette.primary, textAccent);
    assert.equal(palette.icon, palette.primary);
    assert.equal(palette.link, textAccent);
    assert.equal(palette.active, theme === "light" ? "rgb(29, 78, 216)" : "rgb(191, 219, 254)");
    assert.equal(palette.section, textAccent);
    if (theme === "light") {
      assert.equal(palette.secondary, "#64748b");
      assert.equal(palette.border, "#e2e8f0");
    }
    assert.equal(palette.hairline, theme === "light" ? "rgb(226, 232, 240)" : "rgb(51, 65, 85)");
    const inlineCodeBackground = await page
      .locator("main .sl-markdown-content p code")
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.equal(
      inlineCodeBackground,
      theme === "light" ? "rgb(239, 246, 255)" : "rgb(30, 41, 59)",
    );
    const notice = page.locator(".development-status");
    const noticeStyle = await notice.evaluate((element) => {
      const style = getComputedStyle(element);
      return { border: style.borderColor, radius: Number.parseFloat(style.borderRadius) };
    });
    assert.equal(noticeStyle.border, palette.hairline);
    assert.ok(noticeStyle.radius > 0, "The shadcn alert must retain its default rounded corners");
    const noticeIcon = await notice.locator("svg.lucide-info").boundingBox();
    const noticeText = await notice.locator("svg + div").boundingBox();
    assert.ok(noticeIcon?.width === 16 && noticeIcon.height === 16);
    assert.ok(
      noticeText &&
        Math.abs(noticeIcon.y + noticeIcon.height / 2 - (noticeText.y + noticeText.height / 2)) <=
          1,
      "The alert icon must align with its description",
    );
    const activeBackground = await page
      .locator('#starlight__sidebar a[aria-current="page"]')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.equal(activeBackground, theme === "light" ? "rgb(239, 246, 255)" : "rgb(30, 41, 59)");
    assert.ok(
      await page
        .locator('.pagination-links a[rel="next"]')
        .evaluate((element) => Number.parseFloat(getComputedStyle(element).borderRadius) > 0),
      "Starlight pagination must retain its default rounded corners",
    );
    const shortcut = await page
      .getByRole("button", { name: "Search", exact: true })
      .evaluate((button) => {
        const label = button.querySelector(":scope > kbd");
        const bounds = button.getBoundingClientRect();
        const chip = label.getBoundingClientRect();
        return {
          radius: Number.parseFloat(getComputedStyle(button).borderRadius),
          insets: [bounds.right - chip.right, chip.top - bounds.top, bounds.bottom - chip.bottom],
          borders: [...label.querySelectorAll("kbd")].map(
            (key) => getComputedStyle(key).borderWidth,
          ),
        };
      });
    assert.ok(shortcut.radius > 0, "The compact search button must have rounded corners");
    const [right, top, bottom] = shortcut.insets;
    assert.ok(
      right > 0 && Math.abs(right - top) <= 1 && Math.abs(right - bottom) <= 1,
      `The shortcut's right, top, and bottom insets must match: ${shortcut.insets.join(", ")}`,
    );
    assert.deepEqual(shortcut.borders, ["0px", "0px"]);
    const toggle = await page
      .getByRole("switch", { name: "Dark mode" })
      .first()
      .evaluate((element) => {
        const wrapper = element.parentElement;
        const sun = wrapper.querySelector(".sun-icon");
        const moon = wrapper.querySelector(".moon-icon");
        return {
          radius: Number.parseFloat(getComputedStyle(element).borderRadius),
          sun: getComputedStyle(sun).display,
          moon: getComputedStyle(moon).display,
        };
      });
    assert.ok(toggle.radius > 0);
    assert.equal(toggle.sun === "none", theme === "dark");
    assert.equal(toggle.moon === "none", theme === "light");
    const appearance = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const colors = [body.color, body.backgroundColor];
      const shadows = [...document.querySelectorAll("body *")].filter((element) => {
        const style = getComputedStyle(element);
        return style.boxShadow !== "none" || style.textShadow !== "none";
      });
      return { colors, shadows: shadows.map((element) => element.tagName) };
    });
    assert.deepEqual(
      appearance.colors,
      theme === "light"
        ? ["rgb(15, 23, 42)", "rgb(255, 255, 255)"]
        : ["rgb(248, 250, 252)", "rgb(15, 23, 42)"],
    );
    assert.deepEqual(appearance.shadows, []);
    const logos = await page.evaluate(
      async ({ canonicalLogo, favicon }) => {
        const marks = [getComputedStyle(document.querySelector(".site-title"), "::before")];
        const images = marks.map((style) => {
          const match = /^url\("(.+)"\)$/.exec(style.backgroundImage);
          if (!match) {
            throw new Error("The Efkit logo image is missing");
          }
          return {
            src: match[1],
            width: Number.parseFloat(style.width),
            height: Number.parseFloat(style.height),
          };
        });
        const sources = [
          ...new Set(images.map((image) => image.src)),
          new URL(favicon, location.href).href,
        ];
        const reference = `data:image/svg+xml,${encodeURIComponent(canonicalLogo)}`;
        const matches = await Promise.all(
          [16, 32].flatMap((size) => {
            async function pixels(src) {
              const image = new Image();
              image.src = src;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = size;
              const context = canvas.getContext("2d");
              if (!context) {
                throw new Error("Cannot render logo for verification");
              }
              context.drawImage(image, 0, 0, size, size);
              return context.getImageData(0, 0, size, size).data;
            }
            return sources.map(async (src) => {
              const [expected, actual] = await Promise.all([pixels(reference), pixels(src)]);
              return {
                src,
                size,
                matches: expected.every((value, index) => value === actual[index]),
              };
            });
          }),
        );
        return { images, matches };
      },
      { canonicalLogo, favicon },
    );
    for (const image of logos.images) {
      assert.ok(image.width > 0 && image.height > 0 && Math.abs(image.width - image.height) < 1);
    }
    assert.ok(
      logos.matches.every((logo) => logo.matches),
      `Logo mismatch in ${theme}: ${JSON.stringify(logos.matches)}`,
    );
    await page.addScriptTag({ content: axe.source });
    const results = await page.evaluate(() =>
      globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } }),
    );
    assert.deepEqual(
      results.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map((node) => node.target),
      })),
      [],
      `Accessibility violations in ${theme} theme`,
    );
    if (process.env.DOCS_SCREENSHOTS_DIR) {
      await page.screenshot({ path: join(process.env.DOCS_SCREENSHOTS_DIR, `docs-${theme}.png`) });
    }
  }

  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.locator("dialog[open]").waitFor({ state: "visible" });
  const searchInput = page.locator(".pagefind-ui__search-input");
  await searchInput.focus();
  const searchFocus = await searchInput.evaluate((element) => {
    const style = getComputedStyle(element);
    return { outline: style.outlineStyle, border: style.borderColor };
  });
  assert.equal(searchFocus.outline, "none");
  assert.equal(searchFocus.border, "rgb(96, 165, 250)");
  await searchInput.fill("serviceKey");
  await page
    .getByRole("link", { name: /serviceKey/i })
    .first()
    .waitFor();
  assert.match(
    await page
      .getByRole("link", { name: /serviceKey/i })
      .first()
      .getAttribute("href"),
    /api/,
  );

  await page.keyboard.press("Escape");
  await page.goto(`${server.url}/get-started/first-http/`);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.ok(await github.locator("svg").isVisible());
  assert.equal(await github.getByText("View on GitHub").isVisible(), false);
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior),
    "auto",
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
    true,
    "Mobile page overflows horizontally",
  );
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("link", { name: "Introduction" }).waitFor({ state: "visible" });
  const mobileSections = page.locator('#starlight__sidebar nav[aria-label="Site sections"]');
  if (process.env.DOCS_SCREENSHOTS_DIR) {
    await page.screenshot({ path: join(process.env.DOCS_SCREENSHOTS_DIR, "docs-mobile.png") });
  }
  await mobileSections.getByRole("link", { name: "API References" }).click();
  assert.equal(new URL(page.url()).pathname, "/reference/packages/");
  for (const path of [
    "/",
    "/get-started/installation/",
    "/get-started/first-application/",
    "/get-started/first-http/",
    "/fundamentals/effect/",
    "/capabilities/http/",
    "/guides/cache/",
    "/guides/configuration/",
    "/guides/dependency-injection/",
    "/guides/in-process-task/",
    "/guides/http-client/",
    "/api/core--contracts/interfaces/modulecontext/",
  ]) {
    await page.goto(`${server.url}${path}`);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      true,
      `${path} overflows on mobile`,
    );
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
  }
  await page.goto(`${server.url}/fundamentals/lifecycle/`);
  assert.deepEqual(await page.locator(".lifecycle .phase-heading strong").allTextContents(), [
    "Startup",
    "Execution",
    "Shutdown",
  ]);
  const phaseBoxes = await page.locator(".lifecycle .phase").all();
  const phasePositions = await Promise.all(phaseBoxes.map((phase) => phase.boundingBox()));
  assert.ok(
    phasePositions.every(
      (box, index) => box && (index === 0 || box.y > phasePositions[index - 1].y),
    ),
  );
  await assertFigureContrast(page, "figure.lifecycle");
  await page.setViewportSize({ width: 1280, height: 800 });
  const syntaxColors = [];
  for (const theme of ["light", "dark"]) {
    await page.goto(`${server.url}/get-started/first-http/`);
    await setTheme(page, theme);
    await assertSurfaceColors(page, theme);
    const codeBlock = page.locator(".expressive-code pre").first();
    assert.equal(
      await codeBlock.evaluate(
        (element) =>
          getComputedStyle(
            element.closest('starlight-tabs[data-sync-key^="efkit-code-"]') ?? element,
          ).borderBottomColor,
      ),
      theme === "light" ? "rgb(203, 213, 225)" : "rgb(71, 85, 105)",
    );
    assert.equal(
      await codeBlock
        .locator("code")
        .evaluate((element) => getComputedStyle(element).backgroundColor),
      "rgba(0, 0, 0, 0)",
    );
    const copyButton = page.locator(".expressive-code .copy button").first();
    const copySize = await copyButton.boundingBox();
    assert.ok(copySize?.width === 28 && copySize.height === 28);
    if (theme === "light") {
      const expectedCopy = (await copyButton.getAttribute("data-code")).replaceAll("\x7f", "\n");
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: server.url,
      });
      await page.locator(".expressive-code .frame").first().hover();
      await copyButton.click();
      await page.waitForFunction(
        async (expected) => (await navigator.clipboard.readText()) === expected,
        expectedCopy,
      );
    }
    await page.waitForFunction((selected) => {
      const span = document.querySelector('pre[data-language="ts"] span[style*="--1:"]');
      if (!(span instanceof HTMLElement)) {
        return false;
      }
      const probe = document.createElement("span");
      probe.style.color = span.style.getPropertyValue(selected === "dark" ? "--0" : "--1");
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(span).color === expected;
    }, theme);
    const syntax = await page
      .locator('pre[data-language="ts"]')
      .first()
      .evaluate((element) => {
        const colors = [...element.querySelectorAll("span")].map(
          (span) => getComputedStyle(span).color,
        );
        return { filter: getComputedStyle(element).filter, colors: [...new Set(colors)] };
      });
    assert.equal(syntax.filter, "none");
    assert.ok(
      syntax.colors.some((color) => {
        const channels = color.match(/\d+/g)?.slice(0, 3).map(Number);
        return (
          channels?.length === 3 && (channels[0] !== channels[1] || channels[1] !== channels[2])
        );
      }),
      `The ${theme} code theme must retain syntax colors`,
    );
    syntaxColors.push(syntax.colors);
    await page.addScriptTag({ content: axe.source });
    const results = await page.evaluate(() =>
      globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } }),
    );
    assert.deepEqual(
      results.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map((node) => node.target),
      })),
      [],
      `HTTP tutorial accessibility violations in ${theme} theme`,
    );
  }
  assert.notDeepEqual(syntaxColors[0], syntaxColors[1], "Code colors must follow the site theme");
  const code = page.locator('pre[data-language="ts"]').first();
  assert.equal(await code.getAttribute("tabindex"), "0");
  await code.focus();
  assert.equal(await code.evaluate((element) => document.activeElement === element), true);
  assert.equal(await code.evaluate((element) => element.scrollWidth > element.clientWidth), true);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((element) => element.scrollLeft > 0, await code.elementHandle());
  for (const theme of ["light", "dark"]) {
    for (const path of [
      "/get-started/installation/",
      "/extensions/client-grpc/",
      "/capabilities/messaging/",
      "/artifacts/greeter/",
      "/guides/configuration/",
      "/guides/dependency-injection/",
    ]) {
      await page.goto(`${server.url}${path}`);
      await setTheme(page, theme);
      await assertHighlightedCode(page, theme);
    }
  }
  await page.goto(`${server.url}/guides/dependency-injection/`);
  await Promise.all(
    [
      "A class under its own token",
      "A class under a different token",
      "A value",
      "A generator factory",
      "Disposal",
      "A native Effect layer",
      "During module initialization",
      "Replacing a registration",
      "Singleton",
      "Request",
      "Transient",
      "Own and direct imports",
      "Shared imports",
      "Global modules",
    ].map(async (name) => {
      assert.equal(await page.getByRole("heading", { name, exact: true }).count(), 1);
    }),
  );
  await page.goto(`${server.url}/guides/configuration/`);
  assert.equal(
    await page.getByRole("heading", { name: "Application settings shape", exact: true }).count(),
    1,
  );
  assert.equal(await page.getByRole("row").filter({ hasText: "app.shutdown.timeout" }).count(), 1);
  const expectSelected = async (tabs, label, count) => {
    assert.equal(await tabs.count(), count);
    await Promise.all(
      (await tabs.all()).map(async (group) => {
        assert.equal(
          await group.getByRole("tab", { name: label, exact: true }).getAttribute("aria-selected"),
          "true",
        );
      }),
    );
  };
  await page.goto(`${server.url}/get-started/installation/`);
  const runtimeTabs = () => page.locator('starlight-tabs[data-sync-key="efkit-code-runtime"]');
  await expectSelected(runtimeTabs(), "Node", 1);
  const codeFrame = await runtimeTabs()
    .first()
    .evaluate((element) => {
      const wrapper = element.querySelector(".tablist-wrapper");
      const tabs = wrapper.getBoundingClientRect();
      const code = element
        .querySelector('[role="tabpanel"]:not([hidden]) .frame')
        .getBoundingClientRect();
      const pre = element.querySelector('[role="tabpanel"]:not([hidden]) pre');
      const borders = (target) => {
        const style = getComputedStyle(target);
        return [
          style.borderTopWidth,
          style.borderRightWidth,
          style.borderBottomWidth,
          style.borderLeftWidth,
        ];
      };
      return {
        gap: code.top - tabs.bottom,
        language: getComputedStyle(pre, "::before").content,
        outer: borders(element),
        divider: borders(wrapper),
        inner: borders(pre),
      };
    });
  assert.ok(Math.abs(codeFrame.gap) <= 1, "The tabs and code must form one frame");
  assert.equal(codeFrame.language, '"bash"');
  assert.deepEqual(codeFrame.outer, ["1px", "1px", "1px", "1px"]);
  assert.deepEqual(codeFrame.divider, ["0px", "0px", "1px", "0px"]);
  assert.deepEqual(codeFrame.inner, ["0px", "0px", "0px", "0px"], "No nested code block outline");
  await runtimeTabs().first().getByRole("tab", { name: "Node", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expectSelected(runtimeTabs(), "Bun", 1);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("starlight-synced-tabs__efkit-code-runtime")),
    "Bun",
  );
  await page.reload();
  await expectSelected(runtimeTabs(), "Bun", 1);
  await page.goto(`${server.url}/get-started/first-application/`);
  await expectSelected(runtimeTabs(), "Bun", 2);
  const fileTabs = page.locator(".code-tabs-with-file").first();
  assert.equal(await fileTabs.locator(".code-tabs-filename").textContent(), "src/main.ts");
  assert.equal(await fileTabs.locator(".code-tabs-filename").getAttribute("role"), null);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForFunction((expected) => window.innerWidth === expected, width);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const positions = await fileTabs.evaluate((element) => {
      const file = element.querySelector(".code-tabs-filename").getBoundingClientRect();
      const tab = element.querySelector('[role="tab"]').getBoundingClientRect();
      const frame = element.getBoundingClientRect();
      return { fileRight: file.right, tabLeft: tab.left, frameRight: frame.right };
    });
    assert.ok(
      positions.fileRight <= positions.tabLeft,
      "The filename must not overlap runtime tabs",
    );
    assert.ok(positions.frameRight <= width, "The code frame must fit the viewport");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await runtimeTabs().first().getByRole("tab", { name: "Node", exact: true }).click();
  await expectSelected(runtimeTabs(), "Node", 2);
  await runtimeTabs().last().getByRole("tab", { name: "Bun", exact: true }).click();
  await expectSelected(runtimeTabs(), "Bun", 2);
  await page.goto(`${server.url}/get-started/first-http/`);
  await expectSelected(runtimeTabs(), "Bun", 3);
  await Promise.all(
    (await runtimeTabs().all()).map(async (tabs) => {
      const active = tabs.locator('[role="tabpanel"]:not([hidden])');
      assert.doesNotMatch(await active.textContent(), /@efkit\/http-uws|UwsHttpServer/);
    }),
  );
  await page.goto(`${server.url}/capabilities/cli/`);
  await expectSelected(runtimeTabs(), "Bun", 2);
  assert.match(
    await runtimeTabs().first().locator('[role="tabpanel"]:not([hidden])').textContent(),
    /BunRuntime/,
  );
  await page.goto(`${server.url}/tooling/scaffolding/`);
  await expectSelected(runtimeTabs(), "Bun", 1);
  assert.match(
    await runtimeTabs().first().locator('[role="tabpanel"]:not([hidden])').textContent(),
    /--runtime bun/,
  );
  await page.goto(`${server.url}/ui/getting-started/`);
  await expectSelected(runtimeTabs(), "Bun", 2);
  assert.match(
    await runtimeTabs().nth(0).locator('[role="tabpanel"]:not([hidden])').textContent(),
    /--runtime bun/,
  );
  assert.match(
    await runtimeTabs().nth(1).locator('[role="tabpanel"]:not([hidden])').textContent(),
    /bun dist\/server\/main\.js/,
  );
  // The host is the same on Node and Bun; its tabs pick the renderer, and so does every code tab.
  const rendererTabs = () => page.locator('starlight-tabs[data-sync-key="efkit-code-renderer"]');
  const rendererGroups = await rendererTabs().count();
  assert.ok(rendererGroups >= 2, "The page must hold renderer tabs");
  await expectSelected(rendererTabs(), "Ripple", rendererGroups);
  assert.match(
    await rendererTabs().last().locator('[role="tabpanel"]:not([hidden])').textContent(),
    /NodeHttpServer/,
  );
  await rendererTabs().first().getByRole("tab", { name: "React", exact: true }).click();
  await expectSelected(rendererTabs(), "React", rendererGroups);
  assert.match(
    await rendererTabs().last().locator('[role="tabpanel"]:not([hidden])').textContent(),
    /ReactUiPlatform/,
  );
  await runtimeTabs().last().getByRole("tab", { name: "Node", exact: true }).click();
  await expectSelected(runtimeTabs(), "Node", 2);
  await page.goto(`${server.url}/ui/vite/`);
  await expectSelected(runtimeTabs(), "Node", 1);
  await runtimeTabs().first().getByRole("tab", { name: "Bun", exact: true }).click();
  assert.match(
    await runtimeTabs().first().locator('[role="tabpanel"]:not([hidden])').textContent(),
    /bun dist\/server\/main\.js/,
  );
  await page.goto(`${server.url}/ui/pages-and-layouts/`);
  const uiSidebar = page.locator("#starlight__sidebar .top-level");
  assert.deepEqual(
    (await uiSidebar.locator(":scope > li > a").allTextContents()).map((text) => text.trim()),
    ["Overview", "Get started"],
  );
  assert.deepEqual(
    (await uiSidebar.locator(".group-label").allTextContents()).map((text) => text.trim()),
    ["Build", "Run", "Features", "Help"],
  );
  assert.deepEqual(
    (await uiSidebar.locator(":scope ul a").allTextContents()).map((text) => text.trim()),
    [
      "Vite and assets",
      "Pages and layouts",
      "Slots and detail views",
      "Data and services",
      "Components",
      "Server and browser",
      "How it works",
      "Forms",
      "Dialog",
      "Auth",
      "HTTP client",
      "WebSocket",
      "Server-sent events",
      "Recipes",
      "Troubleshooting",
    ],
  );
  assert.equal(
    (await uiSidebar.locator('a[aria-current="page"]').textContent()).trim(),
    "Pages and layouts",
  );
  console.log(
    "Verified fonts, themes, navigation, synchronized code tabs, mobile layout, and WCAG checks.",
  );
} finally {
  if (browser) {
    await browser.close();
  }
  await server.close();
}
