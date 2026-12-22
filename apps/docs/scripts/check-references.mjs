import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";
import { referencePackages } from "../src/reference-packages.mjs";
import { launchBrowser } from "./launch-browser.mjs";
import { serveDist } from "./serve-dist.mjs";

const server = await serveDist("dist");
let browser;
try {
  browser = await launchBrowser();
  const page = await browser.newPage();
  for (const reference of referencePackages) {
    for (const entry of reference.entrypoints) {
      if (entry.kind !== "declaration") {
        continue;
      }
      const { label } = entry;
      const declaration = resolve(entry.declaration);
      const source = ts.createSourceFile(
        declaration,
        await readFile(declaration, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      assert.equal(source.parseDiagnostics.length, 0, `${label}: invalid declaration syntax`);
      const names = source.statements.flatMap((statement) => {
        if (!ts.isExportDeclaration(statement)) {
          if (ts.isExportAssignment(statement)) {
            assert.ok(!statement.isExportEquals, `${label}: unsupported export assignment`);
            return ["default"];
          }
          assert.ok(
            !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
            `${label}: unsupported direct export`,
          );
          return [];
        }
        assert.ok(
          statement.exportClause && ts.isNamedExports(statement.exportClause),
          `${label}: unsupported export`,
        );
        return statement.exportClause.elements.map((element) => element.name.text);
      });
      assert.ok(names.length, `${label}: no named exports`);
      await page.goto(`${server.url}${entry.href}`);
      const link = page.locator(`#starlight__sidebar a[data-api-package][href="${entry.href}"]`);
      assert.equal(await link.count(), 1, `${label}: missing package link`);
      const group = link.locator("xpath=following-sibling::ul");
      assert.equal(await group.count(), 1, `${label}: missing selected package symbols`);
      assert.equal(await group.locator("ul").count(), 0, `${label}: expected a flat list`);
      assert.equal(
        await page.locator("#starlight__sidebar a[data-api-package] + ul").count(),
        1,
        `${label}: another package is expanded`,
      );
      const documented = new Set(
        (await group.locator("a").allTextContents()).map((text) => text.trim()),
      );
      const missing = names.filter((symbol) => !documented.has(symbol));
      assert.deepEqual(missing, [], `${label}: missing exported symbols`);
    }
  }
  await page.goto(`${server.url}/reference/packages/`);
  await Promise.all(
    referencePackages.map(async (reference) => {
      const row = page
        .getByRole("row")
        .filter({ has: page.getByText(reference.name, { exact: true }) });
      assert.equal(await row.count(), 1, `${reference.name}: missing package index row`);
      assert.equal((await row.locator("td").nth(1).textContent())?.trim(), reference.version);
      if (reference.experimental) {
        assert.match(await row.textContent(), /experimental/i);
      } else {
        assert.doesNotMatch(await row.textContent(), /experimental/i);
      }
      await Promise.all(
        reference.entrypoints.map(async (entry) => {
          assert.equal(
            await row.locator(`a[href="${entry.href}"]`).filter({ hasText: entry.label }).count(),
            1,
            `${entry.label}: missing package index link`,
          );
        }),
      );
    }),
  );
  await page.goto(`${server.url}/tooling/development-config/`);
  await Promise.all(
    referencePackages.flatMap((reference) =>
      reference.entrypoints
        .filter((item) => item.kind === "asset")
        .map(async (entry) => {
          assert.equal(await page.getByText(entry.label, { exact: true }).count(), 1);
        }),
    ),
  );
  console.log(
    "Verified generated reference groups against the selected package export declarations.",
  );
} finally {
  if (browser) {
    await browser.close();
  }
  await server.close();
}
