import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, scaffold } from "../bin/create-nodellm-app.js";

const TEMPLATES = ["tool-agent", "streaming-api", "cron-summarizer"];
const CLI_PATH = fileURLToPath(new URL("../bin/create-nodellm-app.js", import.meta.url));
const PACKAGE_VERSION = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8")
).version;

test("parseArgs reads the directory and template in any form", () => {
  assert.deepEqual(parseArgs(["app", "--template", "streaming-api"]), {
    dir: "app",
    template: "streaming-api",
    help: false,
    version: false,
    unknownFlags: []
  });
  assert.equal(parseArgs(["--template=cron-summarizer", "app"]).template, "cron-summarizer");
  assert.equal(parseArgs(["-t", "tool-agent"]).template, "tool-agent");
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-v"]).version, true);
});

test("parseArgs collects unknown flags without treating them as the project directory", () => {
  assert.deepEqual(parseArgs(["--templte", "tool-agent"]), {
    dir: "tool-agent",
    template: undefined,
    help: false,
    version: false,
    unknownFlags: ["--templte"]
  });
  assert.deepEqual(parseArgs(["demo", "--templte", "tool-agent"]).unknownFlags, ["--templte"]);
});

test("CLI rejects unknown flags and prints usage", () => {
  const cwd = mkdtempSync(join(tmpdir(), "cna-"));
  const result = spawnSync(process.execPath, [CLI_PATH, "demo", "--templte", "tool-agent"], {
    cwd,
    encoding: "utf8"
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown option: --templte/);
  assert.match(result.stdout, /Usage: npx create-nodellm-app/);
  assert.equal(existsSync(join(cwd, "demo")), false);
});

test("CLI prints the version from its package.json", () => {
  const result = spawnSync(process.execPath, [CLI_PATH, "--version"], {
    encoding: "utf8"
  });

  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), PACKAGE_VERSION);
  assert.equal(result.stderr, "");
});

test("CLI supports the -v version alias", () => {
  const result = spawnSync(process.execPath, [CLI_PATH, "-v"], {
    encoding: "utf8"
  });

  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), PACKAGE_VERSION);
});

for (const template of TEMPLATES) {
  test(`scaffold creates a runnable ${template} project`, () => {
    const target = join(mkdtempSync(join(tmpdir(), "cna-")), "My App");
    scaffold(target, template);

    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    assert.equal(pkg.name, "my-app");
    assert.ok(pkg.dependencies["@node-llm/core"]);
    assert.ok(pkg.scripts.start);
    assert.ok(existsSync(join(target, ".gitignore")));
    assert.ok(existsSync(join(target, ".env.example")));
    assert.ok(!existsSync(join(target, "_gitignore")));
    assert.ok(!existsSync(join(target, "_env.example")));
  });
}

test("scaffold refuses an unknown template", () => {
  const target = join(mkdtempSync(join(tmpdir(), "cna-")), "app");
  assert.throws(() => scaffold(target, "nope"), /Unknown template/);
});

test("scaffold refuses a non-empty directory", () => {
  const target = mkdtempSync(join(tmpdir(), "cna-"));
  mkdirSync(join(target, "x"));
  writeFileSync(join(target, "x", "file.txt"), "keep me");
  assert.throws(() => scaffold(join(target, "x"), "tool-agent"), /not empty/);
  assert.equal(readFileSync(join(target, "x", "file.txt"), "utf8"), "keep me");
});
