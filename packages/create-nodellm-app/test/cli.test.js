import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nextSteps, parseArgs, scaffold } from "../bin/create-nodellm-app.js";

const TEMPLATES = ["tool-agent", "streaming-api", "cron-summarizer", "ollama-local"];

test("parseArgs reads the directory and template in any form", () => {
  assert.deepEqual(parseArgs(["app", "--template", "streaming-api"]), {
    dir: "app",
    template: "streaming-api",
    help: false,
    version: false,
    ts: false,
    unknown: []
  });
  assert.equal(parseArgs(["--template=cron-summarizer", "app"]).template, "cron-summarizer");
  assert.equal(parseArgs(["-t", "tool-agent"]).template, "tool-agent");
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["--ts", "app", "-t", "tool-agent"]).ts, true);
});

const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "create-nodellm-app.js");

test("unknown flags are rejected with an error naming the flag and the usage", () => {
  assert.deepEqual(parseArgs(["demo", "--templte", "tool-agent"]).unknown, ["--templte"]);
  const result = spawnSync(process.execPath, [bin, "demo", "--templte", "tool-agent"], {
    encoding: "utf8"
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown option: --templte/);
  assert.match(result.stdout, /Usage: npx create-nodellm-app/);
});

test("--version and -v print the version from package.json", () => {
  const pkg = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8")
  );
  for (const flag of ["--version", "-v"]) {
    assert.equal(parseArgs([flag]).version, true);
    const result = spawnSync(process.execPath, [bin, flag], { encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), pkg.version);
  }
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
    assert.ok(!existsSync(join(target, "_typescript")));
    assert.ok(!existsSync(join(target, "tsconfig.json")));
  });

  test(`scaffold creates a TypeScript ${template} project`, () => {
    const target = join(mkdtempSync(join(tmpdir(), "cna-")), "Typed App");
    scaffold(target, template, { ts: true });

    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    assert.equal(pkg.name, "typed-app");
    assert.equal(pkg.scripts.typecheck, "tsc --noEmit");
    assert.ok(pkg.scripts.start.includes("--import=tsx"));
    assert.ok(pkg.devDependencies.typescript);
    assert.ok(existsSync(join(target, "tsconfig.json")));
    assert.ok(existsSync(join(target, ".env.example")));
    assert.ok(existsSync(join(target, ".gitignore")));
    assert.ok(!existsSync(join(target, "_typescript")));
    const entry = {
      "tool-agent": "index",
      "streaming-api": "server",
      "ollama-local": "server",
      "cron-summarizer": "summarize"
    }[template];
    assert.ok(existsSync(join(target, `${entry}.ts`)));
    assert.ok(!existsSync(join(target, `${entry}.js`)));
    assert.match(readFileSync(join(target, "README.md"), "utf8"), /npm run typecheck/);
  });
}

test("next steps for ollama-local pull the model instead of asking for a key", () => {
  const cwd = mkdtempSync(join(tmpdir(), "cna-"));
  const result = spawnSync(process.execPath, [bin, "demo", "--template", "ollama-local"], {
    encoding: "utf8",
    cwd
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, / {2}ollama pull llama3\.2\n/);
  assert.doesNotMatch(result.stdout, /API key/);
  assert.match(result.stdout, / {2}npm start\n/);
});

test("templates that call a hosted provider keep the API key next step", () => {
  for (const template of ["tool-agent", "streaming-api", "cron-summarizer"]) {
    const cwd = mkdtempSync(join(tmpdir(), "cna-"));
    const result = spawnSync(process.execPath, [bin, `demo-${template}`, "--template", template], {
      encoding: "utf8",
      cwd
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      / {2}cp \.env\.example \.env {4}# then add your provider and API key\n/
    );
    assert.doesNotMatch(result.stdout, /ollama pull/);
  }
});

test("nextSteps lists the project commands for a template", () => {
  assert.deepEqual(nextSteps("my-app", "ollama-local"), [
    "cd my-app",
    "npm install",
    "cp .env.example .env",
    "ollama pull llama3.2",
    "npm start"
  ]);
  assert.deepEqual(nextSteps("my-app", "tool-agent"), [
    "cd my-app",
    "npm install",
    "cp .env.example .env    # then add your provider and API key",
    "npm start"
  ]);
});

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const sharedServer = join(packageDir, "templates", "_shared", "sse-server.js");

test("nextSteps adds the typecheck before npm start for TypeScript projects", () => {
  assert.deepEqual(nextSteps("my-app", "tool-agent", { ts: true }).slice(-2), [
    "npm run typecheck",
    "npm start"
  ]);
});

test("every template file has a JavaScript and a TypeScript version", () => {
  const templates = join(packageDir, "templates");
  const names = (dir, ext) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter((file) => file.endsWith(ext))
          .map((file) => file.slice(0, -ext.length))
          .sort()
      : [];
  for (const template of TEMPLATES) {
    const dir = join(templates, template);
    assert.deepEqual(names(join(dir, "_typescript"), ".ts"), names(dir, ".js"), template);
  }
  const shared = join(templates, "_shared");
  assert.deepEqual(names(shared, ".ts"), names(shared, ".js"));
});

test("both streaming templates get the same server.js from templates/_shared", () => {
  const shared = readFileSync(sharedServer, "utf8");
  assert.match(shared, /process\.env\.NODELLM_MODEL/);
  for (const template of ["streaming-api", "ollama-local"]) {
    assert.ok(!existsSync(join(packageDir, "templates", template, "server.js")));
    const target = join(mkdtempSync(join(tmpdir(), "cna-")), "app");
    scaffold(target, template);
    assert.equal(readFileSync(join(target, "server.js"), "utf8"), shared);
    assert.match(readFileSync(join(target, ".env.example"), "utf8"), /^NODELLM_MODEL=\S+/m);
  }
});

test("_shared is published but not offered as a template", () => {
  const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  assert.ok(pkg.files.some((entry) => "templates/_shared/sse-server.js".startsWith(`${entry}/`)));
  const target = join(mkdtempSync(join(tmpdir(), "cna-")), "app");
  assert.throws(() => scaffold(target, "_shared"), /Unknown template/);
  const result = spawnSync(process.execPath, [bin, "--help"], { encoding: "utf8" });
  assert.doesNotMatch(result.stdout, /_shared/);
});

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
