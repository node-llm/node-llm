import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));

function withPrisma(dir: string, version: string) {
  mkdirSync(join(dir, "node_modules", "prisma"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "prisma", "package.json"), JSON.stringify({ version }));
}

describe("node-llm-orm init", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "orm-cli-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = () => execFileSync("node", [cli, "init"], { cwd: dir, encoding: "utf-8" });
  const schema = () => readFileSync(join(dir, "prisma", "schema.prisma"), "utf-8");

  it("keeps the datasource url for Prisma 5 and 6", () => {
    withPrisma(dir, "6.19.3");
    run();
    expect(schema()).toContain('url      = env("DATABASE_URL")');
    expect(existsSync(join(dir, "prisma.config.ts"))).toBe(false);
  });

  it("keeps the datasource url when Prisma is not installed yet", () => {
    run();
    expect(schema()).toContain('env("DATABASE_URL")');
  });

  it("moves the url to prisma.config.ts for Prisma 7", () => {
    withPrisma(dir, "7.10.1");
    const out = run();
    expect(schema()).not.toContain("DATABASE_URL");
    expect(schema()).toContain('provider = "postgresql"');
    expect(readFileSync(join(dir, "prisma.config.ts"), "utf-8")).toContain('env("DATABASE_URL")');
    expect(out).toContain("adapter");
  });

  it("leaves an existing prisma.config.ts alone", () => {
    withPrisma(dir, "7.10.1");
    writeFileSync(join(dir, "prisma.config.ts"), "// mine\n");
    run();
    expect(readFileSync(join(dir, "prisma.config.ts"), "utf-8")).toBe("// mine\n");
  });
});
