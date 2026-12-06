import axe from "axe-core";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { serveDist } from "./serve-dist.mjs";
import { verifyPromotionOutput } from "./verify-promotion-output.mjs";

const root = process.cwd();
const fixture = await mkdtemp(join(root, ".version-test-"));
const docs = join(fixture, "src/content/docs");
const components = join(fixture, "src/components");
const core = resolve(root, "../../packages/core/dist/index.d.ts");
const trpc = resolve(root, "../../packages/rpc-trpc/dist/index.d.ts");
const tsconfig = resolve(root, "tsconfig.json");

async function write(path, content) {
  await writeFile(join(fixture, path), content);
}

function runBuild(promoted, baseline) {
  return spawnSync(join(root, "node_modules/.bin/astro"), ["build"], {
    cwd: fixture,
    encoding: "utf8",
    env: {
      ...process.env,
      ASTRO_TELEMETRY_DISABLED: "1",
      EFKIT_DOCS_PROMOTE: promoted ?? "",
      EFKIT_DOCS_PROMOTION_BASELINE: baseline ?? "",
    },
    maxBuffer: 20 * 1024 * 1024,
  });
}

function build(promoted, baseline) {
  const result = runBuild(promoted, baseline);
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
  const selector = html.match(
    /<select\b[^>]*class="[^"]*\bdocs-version\b[^"]*"[\s\S]*?<\/select>/,
  )?.[0];
  assert.ok(selector, "Version selector is missing");
  return [...selector.matchAll(/<option\b[^>]*value="([^"]*)"[^>]*>([^<]*)/g)].map((match) => [
    match[2].trim(),
    match[1],
  ]);
}

try {
  await mkdir(docs, { recursive: true });
  await mkdir(join(docs, "reference"));
  await mkdir(join(docs, "artifacts"));
  await mkdir(join(docs, "tooling"));
  await mkdir(components, { recursive: true });
  await mkdir(join(fixture, "scripts"));
  for (const script of [
    "paths-overlap.mjs",
    "promotion-integration.mjs",
    "verify-promotion-output.mjs",
  ]) {
    await copyFile(join(root, "scripts", script), join(fixture, "scripts", script));
  }
  for (const component of [
    "Header.astro",
    "SectionNavigation.astro",
    "ThemeProvider.astro",
    "ThemeSelect.astro",
    "PageTitle.astro",
    "VersionNotice.astro",
    "DevelopmentStatus.astro",
    "SnapshotStatus.astro",
    "VersionedBanner.astro",
  ]) {
    await copyFile(join(root, "src/components", component), join(components, component));
  }
  for (const module of ["section-base.mjs", "site-sections.mjs"]) {
    await copyFile(join(root, "src", module), join(fixture, "src", module));
  }
  await copyFile(join(root, "ec.config.mjs"), join(fixture, "ec.config.mjs"));
  await write("package.json", '{"name":"version-test","private":true,"type":"module"}');
  await write(
    "astro.config.mjs",
    `import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { createStarlightTypeDocPlugin } from "starlight-typedoc";
import starlightVersions from "starlight-versions";
import { promotionIntegration } from "./scripts/promotion-integration.mjs";
import { versions } from "./src/versions.mjs";
const [coreReference, coreSidebar] = createStarlightTypeDocPlugin();
const [trpcReference, trpcSidebar] = createStarlightTypeDocPlugin();
export default defineConfig({ integrations: [starlight({
  title: "Test",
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
    "src/content/docs/tooling/schema-generation.md",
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
    .replace('"./src/reference-packages.mjs"', '"../src/reference-packages.mjs"');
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
    ["Development", "/new-page/"],
    ["v2", "/v2/new-page/"],
    ["v1", "/v1/?page-unavailable=1"],
  ]);
  assert.match(await page("v1"), /id="page-unavailable" hidden/);
  const reference = await page("v1/api/functions/servicekey");
  assert.match(reference, /data-pagefind-filter="version:v1"/);
  assert.match(reference, /\/v1\/api\/type-aliases\/class\//);
  assert.match(await page("v2/api/functions/servicekey"), /data-pagefind-filter="version:v2"/);
  assert.match(
    await page("v1/api-rpc"),
    /href="\/v1\/api-rpc\/efkit\/namespaces\/trpcprocedure\/"/,
  );
  assert.match(
    await page("v1/api-rpc/efkit/namespaces/trpcprocedure"),
    /data-pagefind-filter="version:v1"/,
  );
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
    for (const version of ["v1", "v2"]) {
      const results = await search.search("serviceKey", { filters: { version } });
      const matches = await Promise.all(results.results.map((result) => result.data()));
      assert.ok(
        matches.some((match) => match.url.endsWith(`/${version}/api/functions/servicekey/`)),
      );
      assert.ok(matches.every((match) => match.url.includes(`/${version}/`)));
    }
    await search.destroy();
  } finally {
    globalThis.fetch = nativeFetch;
  }

  const server = await serveDist(join(fixture, "dist"));
  let browser;
  try {
    const executablePath =
      process.env.CHROME_PATH ??
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "/usr/bin/chromium");
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${server.url}/new-page/`);
    await page.getByText("Development documentation. Efkit packages are not published.").waitFor();
    await page.goto(`${server.url}/v1/`);
    const snapshotSections = page.locator('header.header nav[aria-label="Site sections"]');
    assert.equal(
      await snapshotSections.getByRole("link", { name: "Documentation" }).getAttribute("href"),
      "/v1/",
    );
    assert.equal(
      await snapshotSections.getByRole("link", { name: "API References" }).getAttribute("href"),
      "/v1/reference/packages/",
    );
    assert.equal(
      await page.getByText("Development documentation. Efkit packages are not published.").count(),
      0,
    );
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
      await sections.getByRole("link", { name: "API References" }).getAttribute("href"),
      "/v1/reference/packages/",
    );
    assert.equal(
      await sections.getByRole("link", { name: "API References" }).getAttribute("aria-current"),
      "true",
    );
    assert.equal(
      await page.getByText("Development documentation. Efkit packages are not published.").count(),
      0,
    );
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
    const visibleSelector = page.locator(".docs-version:visible").first();
    await visibleSelector.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await visibleSelector.evaluate((element) => document.activeElement === element),
      true,
    );
    await visibleSelector.selectOption("/v2/api/functions/servicekey/");
    await page.waitForURL("**/v2/api/functions/servicekey/");
    await page.getByText("Pending publication.", { exact: false }).waitFor();
    await page.goto(`${server.url}/v2/new-page/`);
    await page.locator(".docs-version").first().selectOption("/v1/?page-unavailable=1");
    await page.waitForURL("**/v1/?page-unavailable=1");
    await page.getByRole("status").filter({ hasText: "The page is not available" }).waitFor();
  } finally {
    if (browser) {
      await browser.close();
    }
    await server.close();
  }
  const baseline = join(fixture, "pending-baseline");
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
  const badBaseline = join(fixture, "bad-baseline");
  await cp(baseline, badBaseline, { recursive: true });
  const badPage = join(badBaseline, "v2/index.html");
  await writeFile(badPage, `${await readFile(badPage, "utf8")}\nUnexpected change`);
  const changed = runBuild("v2", badBaseline);
  assert.notEqual(changed.status, 0);
  assert.match(changed.stdout + changed.stderr, /Promotion changed snapshot content/);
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
  console.log("Verified two snapshots, version switching, filtered search, and promotion output.");
} finally {
  await rm(fixture, { recursive: true, force: true });
}
