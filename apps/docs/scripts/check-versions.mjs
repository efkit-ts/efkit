import axe from "axe-core";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch-browser.mjs";
import { serveDist } from "./serve-dist.mjs";
import { verifyPromotionOutput } from "./verify-promotion-output.mjs";

const root = process.cwd();
const fixture = await mkdtemp(join(root, ".version-test-"));
const baselineRoot = await mkdtemp(join(tmpdir(), "efkit-version-baseline-"));
const docs = join(fixture, "src/content/docs");
const components = join(fixture, "src/components");
const core = resolve(root, "../../packages/core/core/dist/index.d.ts");
const trpc = resolve(root, "../../packages/rpc/rpc-trpc/dist/index.d.ts");
const tsconfig = resolve(root, "tsconfig.typedoc.json");

async function write(path, content) {
  const target = join(fixture, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}

function runBuild(promoted, baseline, release) {
  const output = join(fixture, "dist");
  if (baseline !== output) {
    rmSync(output, { recursive: true, force: true });
  }
  return spawnSync(join(root, "node_modules/.bin/astro"), ["build"], {
    cwd: fixture,
    encoding: "utf8",
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: "1",
      EFKIT_DOCS_PROMOTE: promoted ?? "",
      EFKIT_DOCS_PROMOTION_BASELINE: baseline ?? "",
      EFKIT_DOCS_RELEASE: release ?? "",
    },
    maxBuffer: 20 * 1024 * 1024,
  });
}

function build(promoted, baseline, release) {
  const result = runBuild(promoted, baseline, release);
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 || /\berror TS\d+:/i.test(result.stdout + result.stderr)) {
    process.stderr.write(result.stdout);
    process.stderr.write(result.stderr);
    throw new Error("Versioned site build failed");
  }
}

async function page(path) {
  return readFile(join(fixture, "dist", path, "index.html"), "utf8");
}

function options(html) {
  const encoded = html.match(
    /<div\b(?=[^>]*\bdata-efkit-version-selector\b)[^>]*\bdata-options="([^"]*)"/,
  )?.[1];
  assert.ok(encoded, "Version selector data is missing");
  return JSON.parse(
    encoded
      .replaceAll("&quot;", '"')
      .replaceAll("&#39;", "'")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&"),
  );
}

try {
  await mkdir(docs, { recursive: true });
  await mkdir(join(docs, "reference"));
  await mkdir(join(docs, "artifacts"));
  await mkdir(join(docs, "tooling"));
  await mkdir(components, { recursive: true });
  await mkdir(join(components, "ui"));
  await mkdir(join(fixture, "src/lib"), { recursive: true });
  await mkdir(join(fixture, "src/styles"), { recursive: true });
  await mkdir(join(fixture, "scripts"));
  await Promise.all(
    ["paths-overlap.mjs", "promotion-integration.mjs", "verify-promotion-output.mjs"].map(
      (script) => copyFile(join(root, "scripts", script), join(fixture, "scripts", script)),
    ),
  );
  await Promise.all(
    [
      "BannerStack.tsx",
      "Header.astro",
      "HeaderShell.tsx",
      "PageTitleShell.tsx",
      "PageUnavailable.tsx",
      "SectionNavigation.astro",
      "SectionNavigation.tsx",
      "StatusNotice.tsx",
      "ThemeProvider.astro",
      "ThemeSelect.astro",
      "ThemeToggle.tsx",
      "VersionSelector.tsx",
      "PageTitle.astro",
      "VersionNotice.astro",
      "DevelopmentStatus.astro",
      "SnapshotStatus.astro",
      "VersionedBanner.astro",
    ].map((component) =>
      copyFile(join(root, "src/components", component), join(components, component)),
    ),
  );
  await Promise.all(
    [
      "alert.tsx",
      "badge.tsx",
      "dropdown-menu.tsx",
      "navigation-menu.tsx",
      "separator.tsx",
      "switch.tsx",
    ].map((component) =>
      copyFile(join(root, "src/components/ui", component), join(components, "ui", component)),
    ),
  );
  await copyFile(join(root, "src/lib/utils.ts"), join(fixture, "src/lib/utils.ts"));
  await copyFile(join(root, "src/styles/site.css"), join(fixture, "src/styles/site.css"));
  await Promise.all(
    [
      "base-path.mjs",
      "rehype-api-reference.mjs",
      "rehype-base.mjs",
      "section-base.mjs",
      "site-sections.mjs",
    ].map((module) => copyFile(join(root, "src", module), join(fixture, "src", module))),
  );
  await copyFile(join(root, "ec.config.mjs"), join(fixture, "ec.config.mjs"));
  const docsManifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  await write(
    "package.json",
    JSON.stringify(
      {
        name: "version-test",
        private: true,
        type: "module",
        dependencies: docsManifest.dependencies,
      },
      null,
      2,
    ),
  );
  await write(
    "astro.config.mjs",
    `import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { fileURLToPath } from "node:url";
import { createStarlightTypeDocPlugin } from "starlight-typedoc";
import starlightVersions from "starlight-versions";
import { promotionIntegration } from "./scripts/promotion-integration.mjs";
import { versions } from "./src/versions.mjs";
const [coreReference, coreSidebar] = createStarlightTypeDocPlugin();
const [trpcReference, trpcSidebar] = createStarlightTypeDocPlugin();
export default defineConfig({ vite: { plugins: [tailwindcss()], resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }, tsconfigPaths: false } }, integrations: [react(), starlight({
  title: "Test",
  social: [{ icon: "github", label: "GitHub", href: "https://github.com/efkit-ts/efkit" }],
  customCss: ["./src/styles/site.css"],
  components: { Banner: "./src/components/VersionedBanner.astro", Header: "./src/components/Header.astro", PageTitle: "./src/components/PageTitle.astro", ThemeProvider: "./src/components/ThemeProvider.astro", ThemeSelect: "./src/components/ThemeSelect.astro" },
  plugins: [coreReference({ entryPoints: [${JSON.stringify(core)}], tsconfig: ${JSON.stringify(tsconfig)}, typeDoc: { entryFileName: "index.md" } }),
    trpcReference({ entryPoints: [${JSON.stringify(trpc)}], output: "api-rpc", tsconfig: ${JSON.stringify(tsconfig)}, typeDoc: { entryFileName: "index.md" } }),
    starlightVersions({ current: { label: "Development" }, versions })],
  sidebar: [{ label: "Guide", items: [{ label: "Home", link: "/" }] }, coreSidebar, trpcSidebar]
}), ...(process.env.EFKIT_DOCS_PROMOTE ? [promotionIntegration(process.env.EFKIT_DOCS_PROMOTE, process.env.EFKIT_DOCS_PROMOTION_BASELINE)] : [])] });`,
  );
  await write(
    "src/content.config.mjs",
    `import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";
import { docsVersionsLoader } from "starlight-versions/loader";
export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  versions: defineCollection({ loader: docsVersionsLoader() })
};`,
  );
  await write("src/content/docs/index.md", "---\ntitle: Test snapshot\n---\n\nTest snapshot.\n");
  await write(
    "src/content/docs/reference/packages.md",
    "---\ntitle: Package index\n---\n\n| Package | Version | Reference |\n| --- | --- | --- |\n| `@efkit/core` | `1.0.0` | [serviceKey](/api/functions/servicekey/) |\n",
  );
  const artifact = await readFile(join(root, "src/content/docs/artifacts/greeter.md"), "utf8");
  await write("src/content/docs/artifacts/greeter.md", artifact);
  await write(
    "src/content/docs/extensions/schema-generation.md",
    "---\ntitle: Schema generation\n---\n\nSchema generation.\n",
  );
  await write(
    "src/versions.mjs",
    'export const versions = [{ slug: "v1", sourceTag: "test-v1", status: "stable" }];',
  );
  build();
  await write(
    "src/content/docs/new-page.md",
    "---\ntitle: New page\n---\n\nOnly the second snapshot has this page.\n",
  );
  await write("src/content/docs/artifacts/greeter.md", `${artifact}\nSecond snapshot marker.\n`);
  await write(
    "src/versions.mjs",
    'export const versions = [{ slug: "v2", sourceTag: "test-v2", status: "pending" }, { slug: "v1", sourceTag: "test-v1", status: "stable" }];',
  );
  build();

  const productionConfig = (await readFile(join(root, "astro.config.mjs"), "utf8"))
    .replaceAll('"./scripts/', '"../scripts/')
    .replace('"./src/reference-packages.mjs"', '"../src/reference-packages.mjs"')
    .replace('"./src/capabilities.mjs"', '"../src/capabilities.mjs"')
    .replace('"./src/base-path.mjs"', '"../src/base-path.mjs"');
  await write("astro.guard.config.mjs", productionConfig);
  const guarded = spawnSync(
    join(root, "node_modules/.bin/astro"),
    ["build", "--config", "astro.guard.config.mjs"],
    { cwd: fixture, encoding: "utf8", env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" } },
  );
  if (guarded.error) {
    throw guarded.error;
  }
  assert.notEqual(guarded.status, 0);
  assert.match(
    guarded.stdout + guarded.stderr,
    /Release snapshots are blocked until release-set filtering and reference provenance/,
  );

  const newPage = await page("v2/new-page");
  assert.deepEqual(options(newPage), [
    {
      available: true,
      channel: "latest",
      current: false,
      href: "/new-page/",
      label: "Development",
      version: "Development",
    },
    {
      available: true,
      channel: "alpha",
      current: true,
      href: "/v2/new-page/",
      label: "v2",
      version: "v2",
    },
    {
      available: false,
      channel: "latest",
      current: false,
      href: "/v1/?page-unavailable=1",
      label: "v1",
      version: "v1",
    },
  ]);
  assert.match(await page("v1"), /id="page-unavailable" hidden/);
  const reference = await page("v1/api/functions/servicekey");
  assert.match(reference, /data-pagefind-filter="version:v1"/);
  assert.match(reference, /\/v1\/api\/type-aliases\/class\//);
  assert.match(await page("v2/api/functions/servicekey"), /data-pagefind-filter="version:v2"/);
  assert.match(await page("v1/api-rpc"), /href="\/v1\/api-rpc\/functions\/procedure\/"/);
  assert.match(await page("v1/api-rpc/functions/procedure"), /data-pagefind-filter="version:v1"/);
  assert.match(await page("v1/reference/packages"), /href="\/v1\/api\/functions\/servicekey\/"/);
  const archivedIndex = await readFile(
    join(fixture, "src/content/docs/v1/reference/packages.md"),
    "utf8",
  );
  assert.match(archivedIndex, /^\|\s*`@efkit\/core`\s*\|\s*`1\.0\.0`\s*\|/m);
  const oldArtifact = await page("v1/artifacts/greeter");
  const newArtifact = await page("v2/artifacts/greeter");
  assert.match(oldArtifact, /greeter\.v1/);
  assert.doesNotMatch(oldArtifact, /Second snapshot marker/);
  assert.match(newArtifact, /Second snapshot marker/);

  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== "file:") {
      return nativeFetch(input, init);
    }
    const bytes = await readFile(fileURLToPath(url));
    const type = url.pathname.endsWith(".pagefind")
      ? "application/wasm"
      : "application/octet-stream";
    return new Response(bytes, { headers: { "Content-Type": type } });
  };
  try {
    const moduleUrl = pathToFileURL(join(fixture, "dist/pagefind/pagefind.js"));
    const pagefind = await import(moduleUrl.href);
    const search = pagefind.createInstance({ language: "en" });
    await search.init();
    await Promise.all(
      ["v1", "v2"].map(async (version) => {
        const results = await search.search("serviceKey", { filters: { version } });
        const matches = await Promise.all(results.results.map((result) => result.data()));
        assert.ok(
          matches.some((match) => match.url.endsWith(`/${version}/api/functions/servicekey/`)),
        );
        assert.ok(matches.every((match) => match.url.includes(`/${version}/`)));
      }),
    );
    await search.destroy();
  } finally {
    globalThis.fetch = nativeFetch;
  }

  const server = await serveDist(join(fixture, "dist"));
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${server.url}/new-page/`);
    await page.getByText("Development documentation.").waitFor();
    await page.goto(`${server.url}/v1/`);
    const snapshotSections = page.locator('header.header nav[aria-label="Site sections"]');
    assert.equal(
      await snapshotSections.getByRole("link", { name: "Documentation" }).getAttribute("href"),
      "/v1/",
    );
    assert.equal(
      await snapshotSections.getByRole("link", { name: "Extensions" }).getAttribute("href"),
      "/v1/extensions/",
    );
    assert.equal(
      await snapshotSections.getByRole("link", { name: "API References" }).getAttribute("href"),
      "/v1/reference/packages/",
    );
    assert.equal(await page.getByText("Development documentation.").count(), 0);
    await page.getByText("Snapshot v1 from tag", { exact: false }).waitFor();
    await page.getByText("Published.", { exact: false }).waitFor();
    assert.equal(await page.getByText("test-v1", { exact: true }).count(), 1);
    assert.equal(
      await page.getByRole("link", { name: "View package versions" }).getAttribute("href"),
      "/v1/reference/packages/",
    );
    await page.goto(`${server.url}/v1/artifacts/greeter/`);
    assert.equal(await page.locator("pre").first().getAttribute("tabindex"), "0");
    await page.goto(`${server.url}/v1/api/functions/servicekey/`);
    const sections = page.locator('header.header nav[aria-label="Site sections"]');
    assert.equal(
      await sections.getByRole("link", { name: "Documentation" }).getAttribute("href"),
      "/v1/",
    );
    assert.equal(
      await sections.getByRole("link", { name: "Extensions" }).getAttribute("href"),
      "/v1/extensions/",
    );
    assert.equal(
      await sections.getByRole("link", { name: "API References" }).getAttribute("href"),
      "/v1/reference/packages/",
    );
    assert.equal(
      await sections.getByRole("link", { name: "API References" }).getAttribute("aria-current"),
      "true",
    );
    assert.equal(await page.getByText("Development documentation.").count(), 0);
    for (const theme of ["light", "dark"]) {
      if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
        await page.getByRole("switch", { name: "Dark mode" }).first().click();
      }
      assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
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
        `Versioned page accessibility violations in ${theme} theme`,
      );
    }
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Search" });
    await dialog.locator(".pagefind-ui__search-input").fill("serviceKey");
    const result = dialog.getByRole("link", { name: /serviceKey/i }).first();
    await result.waitFor();
    assert.match(await result.getAttribute("href"), /\/v1\/api\//);
    await page.keyboard.press("Escape");
    const visibleSelector = page.getByRole("button", { name: "Documentation version" }).first();
    await visibleSelector.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await visibleSelector.evaluate((element) => document.activeElement === element),
      true,
    );
    const triggerFocus = await visibleSelector.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        outline: style.outlineStyle,
        border: style.borderColor,
        background: style.backgroundColor,
      };
    });
    assert.equal(triggerFocus.outline, "none");
    assert.notEqual(triggerFocus.border, triggerFocus.background);
    assert.equal(await visibleSelector.locator(".docs-version-major").textContent(), "v1");
    assert.equal(await visibleSelector.locator(".docs-version-channel").textContent(), "latest");
    assert.equal(await visibleSelector.getAttribute("title"), "v1");
    await visibleSelector.click();
    assert.deepEqual(
      await page
        .getByRole("menuitem")
        .evaluateAll((items) =>
          items.map((item) =>
            [...item.querySelectorAll(".docs-version-major, .docs-version-channel")]
              .map((node) => node.textContent)
              .join(" "),
          ),
        ),
      ["Development", "v2 alpha", "v1 latest"],
    );
    assert.equal(await page.getByText("Available", { exact: true }).count(), 0);
    const layout = await page.locator(".docs-version-option").evaluateAll((items) => {
      const versions = items.filter((item) => item.querySelector(".docs-version-channel"));
      const selected = versions.find((item) => item.getAttribute("aria-current") === "page");
      const icon = selected?.querySelector("svg");
      if (!selected || !icon) {
        throw new Error("The current version or its check icon is missing");
      }
      return {
        channelEdges: versions.map(
          (item) => item.querySelector(".docs-version-channel").getBoundingClientRect().right,
        ),
        checkGap: selected.getBoundingClientRect().right - icon.getBoundingClientRect().right,
      };
    });
    assert.ok(Math.abs(layout.channelEdges[0] - layout.channelEdges[1]) < 1);
    assert.ok(layout.checkGap <= 10, "The check icon must be at the right edge");
    await page.keyboard.press("ArrowDown");
    const focusedOption = page.locator(".docs-version-option:focus");
    assert.equal(await focusedOption.count(), 1);
    assert.equal(
      await focusedOption.evaluate((element) => getComputedStyle(element).outlineStyle),
      "none",
    );
    await page
      .getByRole("menuitem")
      .filter({ has: page.getByText("v2", { exact: true }) })
      .click();
    await page.waitForURL("**/v2/api/functions/servicekey/");
    await page.getByText("Pending publication.", { exact: false }).waitFor();
    await page.goto(`${server.url}/v2/new-page/`);
    await page.getByRole("button", { name: "Documentation version" }).first().click();
    await page
      .getByRole("menuitem")
      .filter({ has: page.getByText("Unavailable", { exact: true }) })
      .click();
    await page.waitForURL("**/v1/?page-unavailable=1");
    await page.getByRole("status").filter({ hasText: "The page is not available" }).waitFor();
    await page.route("**/versions.json", (route) =>
      route.fulfill({
        json: {
          schema: 1,
          versions: [
            { slug: "v1", version: "3.1.0", channel: "latest", pages: [""] },
            { slug: "v2", version: "3.2.0-alpha.2", channel: "alpha", pages: ["", "new-page/"] },
          ],
        },
      }),
    );
    await page.goto(`${server.url}/v2/new-page/`);
    const assembledSelector = page.getByRole("button", { name: "Documentation version" }).first();
    await page.waitForFunction(
      () =>
        document.querySelector(".docs-version-trigger .docs-version-channel")?.textContent ===
        "alpha",
    );
    assert.equal(
      await assembledSelector.locator(".docs-version-major").textContent(),
      "v3.2.0-alpha.2",
    );
    assert.deepEqual(
      await assembledSelector.locator(".docs-version-major").evaluate((label) => {
        const { fontSize, fontWeight } = getComputedStyle(label);
        return { fontSize, fontWeight };
      }),
      { fontSize: "13px", fontWeight: "400" },
    );
    await page.setViewportSize({ width: 320, height: 800 });
    const mobile = await assembledSelector.evaluate((trigger) => {
      const bounds = trigger.getBoundingClientRect();
      const version = trigger.querySelector(".docs-version-major").getBoundingClientRect();
      const channel = trigger.querySelector(".docs-version-channel");
      const icon = trigger.querySelector("svg").getBoundingClientRect();
      return {
        right: bounds.right,
        viewport: window.innerWidth,
        versionRight: version.right,
        iconLeft: icon.left,
        iconRight: icon.right,
        channelDisplay: getComputedStyle(channel).display,
      };
    });
    assert.ok(mobile.right <= mobile.viewport, "The version selector must fit on mobile");
    assert.ok(mobile.versionRight <= mobile.iconLeft, "The full version must not overlap the icon");
    assert.ok(mobile.iconRight <= mobile.right, "The icon must fit inside the selector");
    assert.equal(mobile.channelDisplay, "none");
    const github = page.getByRole("link", { name: "View on GitHub", exact: true });
    const badge = await github.boundingBox();
    assert.ok(
      badge && badge.x >= mobile.right && badge.x + badge.width <= mobile.viewport,
      `The GitHub badge must fit beside the version selector: ${JSON.stringify({ badge, mobile })}`,
    );
    await assembledSelector.click();
    assert.deepEqual(await page.getByRole("menuitem").allTextContents(), [
      "v3.2.0-alpha.2alpha",
      "v3.1.0latestUnavailable",
    ]);
    await page.getByRole("menuitem").nth(1).click();
    await page.waitForURL("**/v1/?page-unavailable=1");
  } finally {
    if (browser) {
      await browser.close();
    }
    await server.close();
  }
  const baseline = join(baselineRoot, "pending");
  await cp(join(fixture, "dist"), baseline, { recursive: true });
  const overlap = runBuild("v2", join(fixture, "dist"));
  assert.notEqual(overlap.status, 0);
  assert.match(overlap.stdout + overlap.stderr, /baseline and build output must not overlap/);
  const rootOverlap = runBuild("v2", "/");
  assert.notEqual(rootOverlap.status, 0);
  assert.match(
    rootOverlap.stdout + rootOverlap.stderr,
    /baseline and build output must not overlap/,
  );
  const badBaseline = join(baselineRoot, "bad");
  await cp(baseline, badBaseline, { recursive: true });
  const badPage = join(badBaseline, "v2/index.html");
  await writeFile(badPage, `${await readFile(badPage, "utf8")}\nUnexpected change`);
  const changed = runBuild("v2", badBaseline);
  assert.notEqual(changed.status, 0);
  assert.match(
    (changed.stdout + changed.stderr).slice(-5_000),
    /Promotion changed snapshot content/,
  );
  build("v2", baseline);
  await verifyPromotionOutput(baseline, join(fixture, "dist"), "v2");
  const publishedIndex = join(fixture, "dist/v2/index.html");
  const published = await readFile(publishedIndex, "utf8");
  assert.match(published, /Published\./);
  await writeFile(publishedIndex, `${published}\nUnexpected change`);
  await assert.rejects(
    () => verifyPromotionOutput(baseline, join(fixture, "dist"), "v2"),
    /changed snapshot content/,
  );
  for (const [version, channel] of [
    ["3.0.0", "latest"],
    ["3.1.0-alpha.0", "alpha"],
  ]) {
    build(undefined, undefined, version);
    const html = await page("");
    const current = options(html).find((option) => option.current);
    assert.equal(current.label, "v3");
    assert.equal(current.version, version);
    assert.equal(current.channel, channel);
    assert.match(html, /aria-label="Documentation version"/);
  }
  console.log("Verified two snapshots, version switching, filtered search, and promotion output.");
} finally {
  await rm(fixture, { recursive: true, force: true });
  await rm(baselineRoot, { recursive: true, force: true });
}
