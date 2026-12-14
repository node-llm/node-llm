#!/usr/bin/env node
// Scaffolds a new NodeLLM project from one of the bundled templates.
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  renameSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const TEMPLATES = {
  "tool-agent": "A chat agent that calls your own tools",
  "streaming-api": "An HTTP endpoint that streams answers (Server-Sent Events)",
  "ollama-local": "A fully local chat that runs on Ollama, no API key",
  "cron-summarizer": "A scheduled job that summarizes text into structured data"
};

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

// Templates that call a hosted provider share these steps; ollama-local needs no key.
const DEFAULT_NEXT_STEPS = [
  "npm install",
  "cp .env.example .env    # then add your provider and API key",
  "npm start"
];

const NEXT_STEPS = {
  "ollama-local": ["npm install", "cp .env.example .env", "ollama pull llama3.2", "npm start"]
};

export function nextSteps(dir, template, { ts = false } = {}) {
  const steps = [...(NEXT_STEPS[template] ?? DEFAULT_NEXT_STEPS)];
  if (ts) steps.splice(steps.indexOf("npm start"), 0, "npm run typecheck");
  return [`cd ${dir}`, ...steps];
}

// Files kept once in templates/_shared, as [file in _shared, name in the project].
// Each .js file has a .ts version beside it, used with --ts.
const SHARED_FILES = {
  "streaming-api": [["sse-server.js", "server.js"]],
  "ollama-local": [["sse-server.js", "server.js"]]
};

function usage() {
  console.log(`Usage: npx create-nodellm-app <project-dir> [--template <name>] [--ts]
       npx create-nodellm-app --version

Options:
  --ts             Generate a TypeScript project

Templates:
${Object.entries(TEMPLATES)
  .map(([name, text]) => `  ${name.padEnd(16)} ${text}`)
  .join("\n")}`);
}

function version() {
  const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "..", "package.json");
  return JSON.parse(readFileSync(pkgPath, "utf8")).version;
}

export function parseArgs(argv) {
  const args = {
    dir: undefined,
    template: undefined,
    help: false,
    version: false,
    ts: false,
    unknown: []
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") args.help = true;
    else if (arg === "-v" || arg === "--version") args.version = true;
    else if (arg === "--ts") args.ts = true;
    else if (arg === "-t" || arg === "--template") args.template = argv[++i];
    else if (arg.startsWith("--template=")) args.template = arg.slice("--template=".length);
    else if (arg.startsWith("-")) args.unknown.push(arg);
    else if (!args.dir) args.dir = arg;
  }
  return args;
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

// The TypeScript files of a template, as [source path, name in the project].
function typescriptFiles(template) {
  const ownDir = join(templatesDir, template, "_typescript");
  const own = existsSync(ownDir)
    ? readdirSync(ownDir).map((file) => [join(ownDir, file), file])
    : [];
  const shared = (SHARED_FILES[template] ?? [])
    .map((names) => names.map((name) => name.replace(/\.js$/, ".ts")))
    .map(([from, to]) => [join(templatesDir, "_shared", from), to])
    .filter(([from]) => existsSync(from));
  return [...own, ...shared];
}

export function scaffold(targetDir, template, { ts = false } = {}) {
  if (!TEMPLATES[template]) {
    throw new Error(
      `Unknown template "${template}". Choose one of: ${Object.keys(TEMPLATES).join(", ")}`
    );
  }
  if (existsSync(targetDir) && readdirSync(targetDir).length > 0) {
    throw new Error(`${targetDir} already exists and is not empty.`);
  }

  const tsFiles = ts ? typescriptFiles(template) : [];
  if (ts && tsFiles.length === 0) {
    throw new Error(`The "${template}" template has no TypeScript version yet.`);
  }

  cpSync(join(templatesDir, template), targetDir, { recursive: true });
  for (const [from, to] of SHARED_FILES[template] ?? []) {
    cpSync(join(templatesDir, "_shared", from), join(targetDir, to));
  }

  rmSync(join(targetDir, "_typescript"), { recursive: true, force: true });
  for (const [from, to] of tsFiles) {
    cpSync(from, join(targetDir, to));
    rmSync(join(targetDir, to.replace(/\.ts$/, ".js")));
  }
  if (ts) {
    cpSync(join(templatesDir, "_typescript", "tsconfig.json"), join(targetDir, "tsconfig.json"));
  }

  // npm drops dotfiles named .gitignore from published packages, so templates ship it as _gitignore.
  for (const [from, to] of [
    ["_gitignore", ".gitignore"],
    ["_env.example", ".env.example"]
  ]) {
    if (existsSync(join(targetDir, from))) renameSync(join(targetDir, from), join(targetDir, to));
  }

  const pkgPath = join(targetDir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  if (ts) {
    for (const [script, command] of Object.entries(pkg.scripts)) {
      pkg.scripts[script] = command
        .replace(/\.js\b/g, ".ts")
        .replace("node --env-file=.env", "node --env-file=.env --import=tsx");
    }
    pkg.scripts.typecheck = "tsc --noEmit";
    pkg.devDependencies = { "@types/node": "^20.19.0", tsx: "^4.21.0", typescript: "^5.9.3" };
    const readmePath = join(targetDir, "README.md");
    writeFileSync(
      readmePath,
      readFileSync(readmePath, "utf8")
        .replace(/\.js\b/g, ".ts")
        .replace("npm start", "npm run typecheck\nnpm start") +
        "\nTypeScript projects use `tsx` to run `.ts` files on Node.js 20.10+.\n"
    );
  }
  pkg.name = basename(targetDir)
    .toLowerCase()
    .replace(/[^a-z0-9-_.]/g, "-");
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.unknown.length > 0) {
    console.error(`Unknown option: ${args.unknown.join(", ")}\n`);
    usage();
    process.exit(1);
  }
  if (args.help) return usage();
  if (args.version) return console.log(version());

  const interactive = process.stdin.isTTY && process.stdout.isTTY;
  let { dir, template } = args;
  const { ts } = args;

  if (!dir) {
    if (!interactive) return (usage(), process.exit(1));
    dir = (await ask("Project directory: (my-nodellm-app) ")) || "my-nodellm-app";
  }

  if (!template) {
    const names = Object.keys(TEMPLATES);
    if (interactive) {
      console.log("\nWhich template?");
      names.forEach((name, i) => console.log(`  ${i + 1}. ${name.padEnd(16)} ${TEMPLATES[name]}`));
      const answer = await ask(`Choose 1-${names.length}: (1) `);
      template = names[Number(answer || 1) - 1] ?? answer;
    } else {
      template = names[0];
    }
  }

  const target = resolve(dir);
  try {
    scaffold(target, template, { ts });
  } catch (error) {
    console.error(`\n${error.message}`);
    process.exit(1);
  }

  console.log(`
Created ${dir} from the "${template}" template${ts ? " (TypeScript)" : ""}.

Next steps:
  ${nextSteps(dir, template, { ts }).join("\n  ")}

Docs: https://nodellm.dev/docs/intro`);
}

// npx runs the bin through a symlink, so compare real paths.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  await main();
}
