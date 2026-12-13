import axe from "axe-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { serveDist } from "./serve-dist.mjs";

const canonicalLogo = await readFile(new URL("../public/logo.svg", import.meta.url), "utf8");
const server = await serveDist("dist");
const executablePath =
  process.env.CHROME_PATH ??
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/chromium");

let browser;
async function assertSquare(locator) {
  await locator.first().waitFor({ state: "visible" });
  const radii = await locator.first().evaluate((element) => {
    const style = getComputedStyle(element);
    return [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
  });
  assert.deepEqual(radii, ["0px", "0px", "0px", "0px"]);
}

async function setTheme(page, theme) {
  await page.waitForFunction(() => {
    const stored = localStorage.getItem("starlight-theme");
    if (stored === "light" || stored === "dark") {
      return true;
    }
    return (
      document.documentElement.dataset.theme ===
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    );
  });
  if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
    await page.getByRole("switch", { name: "Dark mode" }).first().click();
  }
  assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
}

async function assertSurfaceColors(page, theme) {
  const expected = theme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)";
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
    assert.equal(color, expected, `${selector} must have a pure ${theme} background`);
  }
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
      return blocks.length;
    } finally {
      probe.remove();
    }
  }, theme);
  assert.ok((await result.jsonValue()) > 0);
  await result.dispose();
}

try {
  browser = await chromium.launch({ executablePath, headless: true });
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
  assert.ok(navigationGap > 0 && navigationGap <= 17, "The nav must sit next to the logo");

  const search = await page.getByRole("button", { name: "Search", exact: true }).boundingBox();
  const rightGroup = await page.locator(".header .right-group").boundingBox();
  await page.locator("header.header [data-efkit-version-selector]").waitFor({ state: "visible" });
  assert.ok(search && rightGroup);
  assert.ok(search.width <= 192, "The search box must fit the narrower header area");
  assert.ok(
    rightGroup.x - (search.x + search.width) < 32 && search.x > 1280 / 3,
    "The search box must align with the right-hand controls",
  );
  assert.equal(
    await page.getByRole("heading", { name: "Introduction", exact: true, level: 1 }).count(),
    1,
  );
  assert.equal(await page.locator(".hero").count(), 0);
  assert.equal(
    (await page.locator('#starlight__sidebar a[aria-current="page"]').textContent())?.trim(),
    "Introduction",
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
    await document.fonts.load('italic 400 1em "Inter Variable"');
    return {
      wordmarks: [...document.querySelectorAll(".site-title")].map((element) => {
        const style = getComputedStyle(element);
        return { family: style.fontFamily, weight: style.fontWeight };
      }),
      loaded: [...document.fonts].some(
        (font) =>
          font.family.includes("IBM Plex Mono") &&
          font.weight === "700" &&
          font.status === "loaded",
      ),
      body: getComputedStyle(document.body).fontFamily,
      size: getComputedStyle(document.body).fontSize,
      variations: getComputedStyle(document.body).fontVariationSettings,
      features: getComputedStyle(document.body).fontFeatureSettings,
      monoFeatures: getComputedStyle(document.querySelector(".site-title")).fontFeatureSettings,
      interLoaded: [...document.fonts].some(
        (font) =>
          font.family.includes("Inter Variable") &&
          font.style === "normal" &&
          font.weight === "100 900" &&
          font.status === "loaded",
      ),
      interItalicLoaded: [...document.fonts].some(
        (font) =>
          font.family.includes("Inter Variable") &&
          font.style === "italic" &&
          font.weight === "100 900" &&
          font.status === "loaded",
      ),
    };
  });
  assert.equal(brandingFonts.wordmarks.length, 1);
  for (const wordmark of brandingFonts.wordmarks) {
    assert.match(wordmark.family, /^"?IBM Plex Mono"?/);
    assert.equal(wordmark.weight, "700");
  }
  assert.equal(brandingFonts.loaded, true, "The self-hosted wordmark font did not load");
  assert.match(brandingFonts.body, /Inter Variable/);
  assert.equal(brandingFonts.size, "14px");
  assert.equal(brandingFonts.variations, "normal");
  assert.equal(brandingFonts.interLoaded, true, "The self-hosted Inter variable font did not load");
  assert.equal(
    brandingFonts.interItalicLoaded,
    true,
    "The Inter variable italic font did not load",
  );
  for (const feature of ["cv02", "cv03", "cv04", "cv11"]) {
    assert.match(brandingFonts.features, new RegExp(feature));
  }
  for (const feature of ["ss02", "zero"]) {
    assert.match(brandingFonts.monoFeatures, new RegExp(feature));
  }
  const customLogoColors = await page.evaluate((source) => {
    const wrapper = document.createElement("div");
    wrapper.style.color = "rgb(124, 58, 237)";
    wrapper.innerHTML = source;
    document.body.append(wrapper);
    const svg = wrapper.querySelector("svg");
    const colors = () =>
      [...svg.querySelectorAll("path")].map((path) => getComputedStyle(path).fill);
    const inherited = colors();
    svg.style.color = "rgb(14, 116, 144)";
    const overridden = colors();
    wrapper.remove();
    return { inherited, overridden };
  }, canonicalLogo);
  assert.ok(customLogoColors.inherited.length > 0);
  assert.ok(customLogoColors.inherited.every((color) => color === "rgb(124, 58, 237)"));
  assert.ok(customLogoColors.overridden.every((color) => color === "rgb(14, 116, 144)"));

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
      };
    });
    const textAccent = theme === "light" ? "rgb(79, 70, 229)" : "rgb(165, 180, 252)";
    assert.equal(palette.primary, "rgb(99, 102, 241)");
    assert.equal(palette.icon, palette.primary);
    assert.equal(palette.link, textAccent);
    assert.equal(palette.active, textAccent);
    assert.equal(palette.section, textAccent);
    const activeBackground = await page
      .locator('#starlight__sidebar a[aria-current="page"]')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    const activeChannels = activeBackground.match(/\d+/g)?.slice(0, 3).map(Number);
    assert.ok(
      activeChannels?.length === 3 &&
        activeChannels[0] === activeChannels[1] &&
        activeChannels[1] === activeChannels[2] &&
        activeChannels[0] > 0 &&
        activeChannels[0] < 255,
      `The ${theme} navigation highlight must be gray`,
    );
    await assertSquare(page.locator('.pagination-links a[rel="next"]'));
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
    for (const color of appearance.colors) {
      const channels = color.match(/\d+/g)?.slice(0, 3).map(Number);
      assert.ok(
        channels?.length === 3 && channels[0] === channels[1] && channels[1] === channels[2],
      );
    }
    assert.deepEqual(appearance.shadows, []);
    const logos = await page.evaluate(
      async ({ canonicalLogo, favicon }) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--sl-color-accent)";
        document.body.append(probe);
        const brandColor = getComputedStyle(probe).color;
        probe.remove();
        const marks = [getComputedStyle(document.querySelector(".site-title"), "::before")];
        const masks = marks.map((style) => {
          const match = /^url\("(.+)"\)$/.exec(style.maskImage);
          if (!match) {
            throw new Error("The Pieces logo mask is missing");
          }
          return {
            src: match[1],
            color: style.backgroundColor,
            width: Number.parseFloat(style.width),
            height: Number.parseFloat(style.height),
          };
        });
        const sources = [
          ...[...new Set(masks.map((mask) => mask.src))].map((src) => ({ src, ink: "#000" })),
          { src: new URL(favicon, location.href).href, ink: brandColor },
        ];
        const svg = new DOMParser().parseFromString(canonicalLogo, "image/svg+xml").documentElement;
        const matches = [];
        for (const size of [16, 32]) {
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
          for (const { src, ink } of sources) {
            svg.setAttribute("fill", ink);
            const reference = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
            const expected = await pixels(reference);
            const actual = await pixels(src);
            matches.push({
              src,
              size,
              matches: expected.every((value, index) => value === actual[index]),
            });
          }
        }
        return { masks, brandColor, matches };
      },
      { canonicalLogo, favicon },
    );
    for (const mask of logos.masks) {
      assert.ok(mask.width > 0 && mask.height > 0 && Math.abs(mask.width - mask.height) < 1);
      assert.equal(mask.color, logos.brandColor, `Logo must follow the brand accent in ${theme}`);
    }
    assert.ok(
      logos.matches.every((logo) => logo.matches),
      `Pieces logo mismatch in ${theme}: ${JSON.stringify(logos.matches)}`,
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
  await assertSquare(page.locator("dialog[open]"));
  await page.locator(".pagefind-ui__search-input").fill("serviceKey");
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
    "/capabilities/http/",
    "/guides/cache/",
    "/guides/configuration/",
    "/guides/dependency-injection/",
    "/guides/in-process-task/",
    "/guides/http-client/",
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
  await assertSquare(page.locator(".lifecycle .phase"));
  await page.setViewportSize({ width: 1280, height: 800 });
  const syntaxColors = [];
  for (const theme of ["light", "dark"]) {
    await page.goto(`${server.url}/get-started/first-http/`);
    await setTheme(page, theme);
    await assertSurfaceColors(page, theme);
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
  for (const name of [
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
  ]) {
    assert.equal(await page.getByRole("heading", { name, exact: true }).count(), 1);
  }
  await page.goto(`${server.url}/guides/configuration/`);
  assert.equal(
    await page.getByRole("heading", { name: "Application settings shape", exact: true }).count(),
    1,
  );
  assert.equal(await page.getByRole("row").filter({ hasText: "app.shutdown.timeout" }).count(), 1);
  console.log(
    "Verified fonts, theme switching, syntax colors, navigation, search, mobile layout, and WCAG checks in both themes.",
  );
} finally {
  if (browser) {
    await browser.close();
  }
  await server.close();
}
