import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

await test("checks versioned links and stylesheets under the configured base", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "efkit-doc-links-"));
  try {
    await mkdir(path.join(root, "dist/guide"), { recursive: true });
    await mkdir(path.join(root, "dist/_astro"));
    await writeFile(
      path.join(root, "dist/index.html"),
      '<a href="/efkit/v1/guide/#start">Guide</a><a href="/efkit/v1/llms.txt">LLMs</a><link rel="stylesheet" href="/efkit/v1/_astro/site.css"><script src="/efkit/v1/_astro/app.js"></script><pre><code>html`&#x3C;a href="/">Home&#x3C;/a>`</code></pre>',
    );
    await writeFile(path.join(root, "dist/guide/index.html"), '<h1 id="start">Guide</h1>');
    await writeFile(path.join(root, "dist/_astro/site.css"), "body {}\n");
    await writeFile(path.join(root, "dist/_astro/app.js"), "");
    await writeFile(path.join(root, "dist/llms.txt"), "# Efkit\n");
    const script = fileURLToPath(new URL("./check-links.mjs", import.meta.url));
    const options = {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, EFKIT_DOCS_BASE: "/efkit/v1" },
    };
    assert.equal(spawnSync(process.execPath, [script], options).status, 0);
    await writeFile(
      path.join(root, "dist/guide/index.html"),
      '<link rel="stylesheet" href="/efkit/v1/_astro/missing.css"><h1 id="start">Guide</h1>',
    );
    const invalid = spawnSync(process.execPath, [script], options);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /missing stylesheet/);
    await writeFile(
      path.join(root, "dist/guide/index.html"),
      '<a href="/efkit/v1/missing.txt">Gone</a><h1 id="start">Guide</h1>',
    );
    const text = spawnSync(process.execPath, [script], options);
    assert.notEqual(text.status, 0);
    assert.match(text.stderr, /missing \/efkit\/v1\/missing\.txt/);
    await writeFile(
      path.join(root, "dist/index.html"),
      '<script src="/efkit/v1/_astro/missing.js"></script><script>import("/pagefind/pagefind.js")</script>',
    );
    const missingAsset = spawnSync(process.execPath, [script], options);
    assert.notEqual(missingAsset.status, 0);
    assert.match(missingAsset.stderr, /missing asset/);
    assert.match(missingAsset.stderr, /script loads from the domain root/);
    await writeFile(path.join(root, "dist/_astro/missing.js"), "");
    const unbasedScript = spawnSync(process.execPath, [script], options);
    assert.notEqual(unbasedScript.status, 0);
    assert.match(unbasedScript.stderr, /script loads from the domain root/);
    await writeFile(path.join(root, "dist/index.html"), '<img src="/_astro/image.svg">');
    const unbasedAsset = spawnSync(process.execPath, [script], options);
    assert.notEqual(unbasedAsset.status, 0);
    assert.match(unbasedAsset.stderr, /is outside \/efkit\/v1/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
