import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const version = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).version;

test("every store gets the same version", () => {
  for (const file of [".claude-plugin/plugin.json", ".cursor-plugin/plugin.json", "gemini-extension.json"]) assert.equal(version(file), version("package.json"), file);
});
