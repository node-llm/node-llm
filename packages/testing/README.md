# @node-llm/testing 🌑🟢🧪

Deterministic testing infrastructure for NodeLLM-powered AI systems. Your tests run the same code as production, without calling a model.

**Framework Support**: ✅ Vitest (native) | ✅ Jest (compatible) | ✅ Any test framework (core APIs)

---

## 🧭 The Philosophy: Two-Tier Testing

We believe AI testing should never be flaky or expensive. We provide two distinct strategies:

### 1. VCR (Integration Testing) 📼

**When to use**: To verify your system works with real LLM responses without paying for every test run.

- **High Fidelity**: Records what the provider answered, as NodeLLM returns it.
- **Security First**: Removes API keys and tokens from the recordings ("cassettes"). Add your own rules for personal data.
- **CI Safe**: Fails-fast in CI if a cassette is missing, preventing accidental live API calls.

### 2. Mocker (Unit Testing) 🎭

**When to use**: To test application logic, edge cases (errors, rate limits), and rare tool-calling paths.

- **Declarative**: Fluent API to define expected prompts and responses.
- **Multimodal**: Native support for `chat`, `embed`, `paint`, `transcribe`, `speak`, `generateVideo`, `generateMusic`, `moderate`, and `judge`.
- **Streaming**: Simulate token-by-token delivery to test real-time UI logic.

---

## 📦 Installation

```bash
npm install --save-dev @node-llm/testing vitest
```

> npm 10 can fail here with `Cannot read properties of null (reading 'edgesOut')`. It is an npm bug that `npm install vitest@4` alone sets off too. Use npm 11 (`npm install -g npm@11`) or pnpm, or add `--legacy-peer-deps`.

---

## 📼 VCR Usage

### Basic Interaction

Wrap your tests in `withVCR` to replay a recording of the model's answers.

```typescript
import { withVCR } from "@node-llm/testing";

it(
  "calculates sentiment correctly",
  withVCR(async () => {
    const result = await mySentimentAgent.run("I love NodeLLM!");
    expect(result.sentiment).toBe("positive");
  })
);
```

Record it once with `VCR_MODE=record npm test`, which calls the real provider. After that, tests replay the cassette. A test without one fails with "Cassette not found" rather than calling the provider.

### Hierarchical Organization 📂

Organize your cassettes into nested subfolders to match your test suite structure.

```typescript
import { describeVCR, withVCR } from "@node-llm/testing";

describeVCR("Authentication", () => {
  describeVCR("Login", () => {
    it(
      "logs in successfully",
      withVCR(async () => {
        // Cassette saved to: test/cassettes/authentication/login/logs-in-successfully.json
      })
    );
  });
});
```

### Security & Scrubbing 🛡️

The VCR automatically redacts `api_key`, `authorization`, and other sensitive headers. You can add custom redaction:

```typescript
withVCR({
  // Gets the recorded call, returns what to save
  scrub: (data) => JSON.parse(JSON.stringify(data).replace(/SSN: \d+/g, "[REDACTED_SSN]"))
}, async () => { ... });
```

---

## 🎭 Mocker Usage

### Fluent, Explicit Mocking

Define lightning-fast, zero-network tests for your agents.

```typescript
import { mockLLM } from "@node-llm/testing";

const mocker = mockLLM();

// Exact match
mocker.chat("Ping").respond("Pong");

// Regex match
mocker.chat(/hello/i).respond("Greetings!");

// Simulate a Tool Call
mocker.chat("What's the weather?").callsTool("get_weather", { city: "London" });

// Simulate Multiple Tool Calls (for agents)
mocker.chat(/book flight/).callsTools([
  { name: "search_flights", args: { from: "NYC", to: "LAX" } },
  { name: "check_weather", args: { city: "LAX" } }
]);
```

### Streaming Mocks 🌊

Test your streaming logic by simulating token delivery.

```typescript
mocker.chat("Tell a story").stream(["Once ", "upon ", "a ", "time."]);
```

### Multimodal Mocks 🎨

```typescript
mocker.paint(/a cat/i).respond({ url: "https://mock.com/cat.png" });
mocker.embed("text").respond({ vectors: [[0.1, 0.2, 0.3]] });
```

### Sequence Mocks (Multi-turn) 🔄

For testing agentic conversations with multiple turns:

```typescript
// Each call consumes the next response
mocker
  .chat(/help/)
  .sequence(["What do you need help with?", "Here's the answer.", "Anything else?"]);

const res1 = await agent.ask("Help me"); // → "What do you need help with?"
const res2 = await agent.ask("Help more"); // → "Here's the answer."
const res3 = await agent.ask("Help again"); // → "Anything else?"
```

### Limited Matches with times() ⏱️

```typescript
// First 2 calls return "Try again", then falls through
mocker.chat(/retry/).times(2).respond("Try again");
mocker.chat(/retry/).respond("Giving up");
```

### Call Verification & History 🕵️‍♀️

Inspect what requests were sent to your mock, enabling "spy" style assertions.

```typescript
// 1. Check full history
const history = mocker.history;
expect(history.length).toBe(1);

// 2. Filter by method
const chats = mocker.getCalls("chat");
expect(chats[0].args[0].messages[0].content).toContain("Hello");

// 3. Get the most recent call
const lastEmbed = mocker.getLastCall("embed");
expect(lastEmbed.args[0].input).toBe("text to embed");

// 4. Reset history (keep mocks)
mocker.resetHistory();

// 5. Snapshot valid request structures
expect(mocker.getLastCall().prompt).toMatchSnapshot();
```

---

## 🛣️ Decision Tree: VCR vs Mocker

Choose the right tool for your test:

```
Does your test need to verify behavior against REAL LLM responses?
├─ YES → Use VCR (integration testing)
│   ├─ Do you need to record the first time and replay afterward?
│   │   └─ YES → Record once with `VCR_MODE=record`, then "auto" mode replays
│   ├─ Are you testing in CI/CD? (No live API calls allowed)
│   │   └─ YES → Set VCR_MODE=replay in CI
│   └─ Need custom scrubbing for sensitive data?
│       └─ YES → Use withVCR({ scrub: ... })
│
└─ NO → Use Mocker (unit testing)
    ├─ Testing error handling, edge cases, or rare paths?
    │   └─ YES → Mock the error with mocker.chat(...).respond({ error: ... })
    ├─ Testing streaming token delivery?
    │   └─ YES → Use mocker.chat(...).stream([...])
    └─ Testing tool-calling paths without real tools?
        └─ YES → Use mocker.chat(...).callsTool(name, params)
```

**Quick Reference**:

- **VCR**: Prompts, tool loops and parsing, checked against real answers
- **Mocker**: Business logic, UI interactions, error scenarios, tool orchestration

### At-a-Glance Comparison

| Use Case                | VCR               | Mocker |
| ----------------------- | ----------------- | ------ |
| Real provider behavior  | ✅                | ❌     |
| CI-safe (no live calls) | ✅ (after record) | ✅     |
| No network calls        | ✅ (after record) | ✅     |
| Error simulation        | ⚠️ (record real)  | ✅     |
| Tool orchestration      | ✅                | ✅     |
| Streaming tokens        | ✅                | ✅     |

---

## ⚙️ Configuration

### Environment Variables

| Env Variable       | Description                                  | Default          |
| ------------------ | -------------------------------------------- | ---------------- |
| `VCR_MODE`         | `record`, `replay`, `auto`, or `passthrough` | `auto`           |
| `VCR_CASSETTE_DIR` | Base directory for cassettes                 | `test/cassettes` |
| `CI`               | When set, VCR refuses to record              | (Auto-detected)  |

### Programmatic Configuration

Configure VCR globally for all instances in your test suite:

```typescript
import { configureVCR, resetVCRConfig } from "@node-llm/testing";

// Before all tests
beforeAll(() => {
  configureVCR({
    // Custom keys to redact in cassettes
    sensitiveKeys: ["api_key", "bearer_token", "custom_secret"],

    // Custom regex patterns to redact
    sensitivePatterns: [/api_key=[\w]+/g, /Bearer ([\w.-]+)/g]
  });
});

// After all tests
afterAll(() => {
  resetVCRConfig();
});
```

### Per-Instance Configuration

Override global settings for a specific VCR instance:

```typescript
withVCR(
  {
    mode: "replay",
    cassettesDir: "./test/fixtures",
    sensitivePatterns: [/\S+@example\.com/g],
    sensitiveKeys: ["session_token"]
  },
  async () => {
    // Test runs here
  }
);
```

---

## 🧪 Framework Integration

### Vitest (Native Support)

Vitest is the primary test framework with optimized helpers:

```typescript
import { it, describe } from "vitest";
import { mockLLM, withVCR, describeVCR } from "@node-llm/testing";

describeVCR("Payments", () => {
  it(
    "processes successfully",
    withVCR(async () => {
      // ✨ withVCR auto-detects test name ("processes successfully")
      // ✨ describeVCR auto-manages scopes
    })
  );
});
```

### Jest Compatibility

All core APIs work with Jest. The only difference: `withVCR()` can't find the test's name, so pass one:

```typescript
import { it } from "@jest/globals";
import { mockLLM, withVCR, describeVCR } from "@node-llm/testing";

describeVCR("Payments", () => {
  // Pass the cassette's name yourself
  it(
    "processes successfully",
    withVCR("processes-successfully", async () => {
      // Test logic here
    })
  );
});

it("uses a mock", async () => {
  const mocker = mockLLM({ strict: true });
  mocker.chat("pay").respond("done");
  // Test logic here
  mocker.clear();
});
```

### Framework Support Matrix

| API             | Vitest         | Jest             | Any Framework    |
| --------------- | -------------- | ---------------- | ---------------- |
| `mockLLM()`     | ✅             | ✅               | ✅               |
| `describeVCR()` | ✅             | ✅               | ✅               |
| `setupVCR()`    | ✅             | ✅               | ✅               |
| `withVCR()`     | ✅ (auto name) | ⚠️ (manual name) | ⚠️ (manual name) |
| Mocker class    | ✅             | ✅               | ✅               |
| VCR class       | ✅             | ✅               | ✅               |

Only the automatic test name needs Vitest.

### Any Test Framework

Using raw classes for maximum portability:

```typescript
import { Mocker, setupVCR } from "@node-llm/testing";

// Mocker - works everywhere
const mocker = new Mocker();
mocker.chat("hello").respond("hi");
// ... run test ...
mocker.clear();

// VCR - works everywhere; setupVCR() starts it, stop() saves the cassette
const vcr = setupVCR("test-name");
// ... run test ...
await vcr.stop();
```

---

## 🚨 Error Handling & Debugging

### VCR Common Issues

#### Missing Cassette

**Error**: `VCR[your-test]: Cassette not found at .../test/cassettes/your-test.json`

**Cause**: The test has no recording yet. Neither `replay` nor `auto` makes one.

**Solution**:

```bash
# Record it once, with a real API key. This calls the provider.
VCR_MODE=record npm test

# From then on, the default "auto" mode replays it
npm test
```

#### Cassette Out of Date

**Error**: `VCR[your-test]: No more interactions for chat`

**Cause**: Your code made more calls than the recording holds. A cassette is replayed in order, call by call: requests are not compared, so a changed prompt still gets the old answer.

**Solution**: Record the test again after you change its prompts, model or tools. Recording replaces the old cassette:

```bash
VCR_MODE=record npm test -- your-test
```

#### Sensitive Data Not Scrubbed

**Problem**: Something private appears in a cassette

**Solution**: Add custom scrubbing rules

```typescript
import { configureVCR } from "@node-llm/testing";

configureVCR({
  sensitiveKeys: ["x-api-key", "authorization", "custom_token"],
  sensitivePatterns: [/Bearer ([\w.-]+)/g]
});
```

### Mocker Common Issues

#### Strict Mode

**Error**: `Mocker: Unexpected LLM call to 'chat'`

**Cause**: In strict mode, your code made a call that no mock matches.

**Solution**: Add the missing mock. To see what was asked, print the last call:

```typescript
console.log(mocker.getLastCall()?.prompt);

mocker.chat("unexpected question").respond("mocked response");
```

Without strict mode, a call that no mock matches goes to the real provider. Use `mockLLM({ strict: true })` so that a test can never do that.

#### Streams Take a List

```typescript
mocker.chat("story").stream(["Once ", "upon ", "a ", "time."]); // a list of pieces, not one string
```

### Debug Information

Get detailed insight into what mocks are registered:

```typescript
const mocker = mockLLM();
mocker.chat("hello").respond("hi");
mocker.embed("text").respond({ vectors: [[0.1, 0.2]] });

const debug = mocker.getDebugInfo();
console.log(debug);
// Output:
// {
//   totalMocks: 2,
//   methods: ["chat", "embed"]
// }
```

---

## 📚 Type Documentation

### VCROptions

```typescript
interface VCROptions {
  // Recording/Replay behavior
  mode?: "record" | "replay" | "auto" | "passthrough";
  cassettesDir?: string;

  // Security & Scrubbing
  sensitiveKeys?: string[];
  sensitivePatterns?: RegExp[];
  scrub?: (data: unknown) => unknown;

  // Folders inside cassettesDir, in place of describeVCR()
  scope?: string | string[];
}
```

### MockerOptions

```typescript
interface MockerOptions {
  // Throw on a call that no mock matches, instead of calling the provider
  strict?: boolean;
}
```

### MockResponse

```typescript
interface MockResponse {
  // Chat
  content?: string | null;
  tool_calls?: ToolCall[];
  thinking?: ThinkingResult;
  chunks?: string[] | ChatChunk[]; // streaming
  usage?: { input_tokens: number; output_tokens: number; total_tokens: number };
  finish_reason?: string | null;
  citations?: Citation[]; // web search
  webSources?: WebSource[];

  // Fail with this error
  error?: Error;

  // Other calls
  vectors?: number[][]; // embed
  text?: string; // transcribe
  url?: string; // paint, generateVideo, generateMusic
  data?: string; // base64: paint, speak, generateVideo, generateMusic
  mime_type?: string; // type of data
  timestamps?: SpeechTimestamp[]; // speak
  results?: ModerationResult[]; // moderate
  answers?: Record<string, unknown>; // judge
  model?: string; // judge
  metadata?: Record<string, unknown>;
}
```

### MockerDebugInfo

```typescript
interface MockerDebugInfo {
  // Total number of mocks defined
  totalMocks: number;

  // Array of unique method names used ("chat", "embed", etc.)
  methods: string[];
}
```

### MockCall

```typescript
interface MockCall {
  // The method name ("chat", "stream", etc.)
  method: string;

  // The arguments passed to the method
  args: unknown[];

  // Timestamp of the call
  timestamp: number;

  // Convenience prompt accessor (e.g. messages, input text)
  prompt?: unknown;
}
```

---

## 🏛️ Integration with @node-llm/orm

The testing tools operate at the `providerRegistry` level. This means they **automatically** intercept LLM calls made by the ORM layer.

### Pattern: Testing Database Persistence

When using `@node-llm/orm`, you can verify both the database state and the LLM response in a single test.

```typescript
import { withVCR } from "@node-llm/testing";
import { createChat } from "@node-llm/orm/prisma";

it(
  "saves the LLM response to the database",
  withVCR(async () => {
    // 1. Setup ORM Chat
    const chat = await createChat(prisma, llm, { model: "gpt-6.2-sol" });

    // 2. Interaction (VCR intercepts the LLM call)
    await chat.ask("Hello ORM!");

    // 3. Verify DB state (standard Prisma/ORM assertions)
    const messages = await prisma.llmMessage.findMany({
      where: { chatId: chat.id }
    });

    expect(messages).toHaveLength(2); // User + Assistant
    expect(messages[1].content).toBeDefined();
  })
);
```

### Pattern: Mocking Rare Logic

Use the `Mocker` to test how your application handles complex tool results or errors without setting up a real LLM.

```typescript
import { mockLLM } from "@node-llm/testing";

it("handles tool errors in ORM sessions", async () => {
  const mocker = mockLLM();
  mocker.chat("Search docs").respond({ error: new Error("DB Timeout") });

  const chat = await loadChat(prisma, llm, "existing-id");

  await expect(chat.ask("Search docs")).rejects.toThrow("DB Timeout");
});
```

---

## 🤖 Testing Agents & AgentSessions

When testing the Agent class or AgentSession (from `@node-llm/orm`), the same VCR and Mocker tools apply—they intercept at the provider level.

### VCR with Agents

```typescript
import { withVCR } from "@node-llm/testing";
import { SupportAgent } from "./agents/support-agent";

it(
  "answers support questions",
  withVCR(async () => {
    const agent = new SupportAgent();
    const response = await agent.ask("How do I reset my password?");

    expect(response.content).toContain("password");
  })
);
```

### Mocker with Agents

```typescript
import { mockLLM } from "@node-llm/testing";
import { SupportAgent } from "./agents/support-agent";

it("uses tools defined in agent class", async () => {
  const mocker = mockLLM();

  // Mock the tool call the agent will make
  mocker.chat(/password/).callsTool("search_docs", { query: "password reset" });
  mocker.chat().respond("To reset your password, go to Settings > Security.");

  const agent = new SupportAgent();
  const response = await agent.ask("How do I reset my password?");

  expect(response.content).toContain("Settings");
  expect(mocker.getCalls()).toHaveLength(2); // Tool call + final response
});
```

### Testing AgentSession Persistence

For `AgentSession` from `@node-llm/orm`, mock both the LLM and database:

```typescript
import { mockLLM } from "@node-llm/testing";

it("resumes session with history", async () => {
  const mocker = mockLLM();
  mocker.chat(/continue/).respond("As we discussed earlier...");

  // Create session with mocked LLM
  const session = await createAgentSession(prismaMock, llm, SupportAgent);

  // Resume later
  const loaded = await loadAgentSession(prismaMock, llm, SupportAgent, session.id);
  const response = await loaded.ask("Continue our chat");

  expect(response.content).toContain("discussed earlier");
});
```

---

## 🏛️ Architecture Contract

- **Clean up after each test**: `withVCR` clears itself when its test ends. A mocker stays active until you call `mocker.clear()`, so do that in `afterEach`.
- **Deterministic**: A replayed cassette gives the same answers in the same order every time.
- **Explicit > Implicit**: We prefer explicit mock definitions over complex global state.

---

## 🔧 Troubleshooting

### SyntaxError: Unexpected identifier 'assert'

If you encounter this error in CI (especially with Node.js 22.x), add the following to your `vitest.config.ts`:

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    server: {
      deps: {
        inline: [/@node-llm/]
      }
    }
  }
});
```

This tells Vitest to bundle `@node-llm` packages instead of loading them as external modules, avoiding JSON import assertion compatibility issues across Node.js versions.
