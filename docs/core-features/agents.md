---
layout: default
title: Agents
nav_order: 6
parent: Core Features
permalink: /core-features/agents
description: Build intelligent agents with a declarative class-based DSL for model routing, RAG, multi-agent collaboration, and more.
---

# {{ page.title }}
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

The `Agent` class provides a declarative way to define reusable agents with static configuration. The settings sit at the top of the class, much like class macros in Ruby on Rails.

```bash
npm install @node-llm/core
```

---

## Basic Usage <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.11.0+</span>

Define agents using static properties on a class:

```typescript
import { Agent, createLLM } from "@node-llm/core";

// Define an agent with static properties
class AssistantAgent extends Agent {
  static model = "gpt-6.2-sol";
  static instructions = "You are a helpful assistant. Be concise.";
  static maxTokens = 2000;
}

// Create and use
const llm = createLLM({ provider: "openai" });
const agent = new AssistantAgent({ llm });
const response = await agent.ask("What is the capital of France?");
```


### Agent Methods

**Instance Methods:**

| Method | Description |
|:-------|:------------|
| `ask(prompt)` | Send a message and get a response |
| `say(prompt)` | Alias for `ask()` |
| `stream(prompt)` | Stream the response |
| `withInstructions(text, opts?)` | Add or replace instructions on the underlying chat |
| `withTools(tools, opts?)` | Add or replace tools on the underlying chat |
| `use(tool)` | Alias for `withTools([tool])` |
| `history` (getter) | The conversation history of the underlying chat |
| `modelId` (getter) | The resolved model ID in use |
| `totalUsage` (getter) | Aggregate token usage across the conversation, subagents included |
| `queue(message, opts?)` | Add a user message while an ask is running (see [Long Conversations](long-conversations.md#adding-messages-while-it-works)) |
| `queuedMessages` (getter), `takeQueued()` | See or take the messages still waiting |
| `compaction` (getter), `onCompaction(fn)` | The summary in use, and a hook for each new one |
| `countUsage(usage)` | Count a model call your tool made itself |
| `underlyingChat` (getter) | Access the raw `Chat` instance for advanced operations |

**Static Methods** <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.11.0+</span>

| Method | Description |
|:-------|:------------|
| `Agent.ask(prompt)` | One-liner execution (creates instance automatically) |
| `Agent.stream(prompt)` | One-liner streaming |

```typescript
// Static API (one-liner)
const result = await AssistantAgent.ask("What is TypeScript?");

// Instance API (traditional)
const agent = new AssistantAgent({ llm });
const reply = await agent.ask("What is TypeScript?");
```

### Available Static Properties

| Property | Type | Description |
|:---------|:-----|:------------|
| `model` | `string` | The model ID to use (e.g., "gpt-6.2-sol") |
| `provider` | `string` | Force a specific provider (e.g., "openai") |
| `instructions` | `string` | System prompt for the agent |
| `tools` | `Tool[]` | Array of Tool classes to register |
| `temperature` | `number` | Sampling temperature (0-2); left out for models that reject one |
| `thinking` | `boolean \| object` | Reasoning settings, such as `{ effort: "high" }` (see [Reasoning](reasoning.md)) |
| `schema` | `ZodSchema` | Output schema for structured responses |
| `params` | `Record<string, unknown>` | Provider-specific request parameters |
| `headers` | `Record<string, string>` | Custom headers for requests |
| `maxTokens` | `number` | Maximum tokens in the response |
| `promptCache` | `boolean` | Cache the repeated start of each request (see [Prompt Caching](chat.html#prompt-caching)) |
| `webSearch` | `WebSearchOptions` | Let the model search the web (see [Web Search](web-search.md)) |
| `compaction` | `CompactionOptions` | Summarize older messages before they outgrow the model (see [Long Conversations](long-conversations.md)) |
| `maxToolCalls` | `number` | Maximum rounds of tool calls per ask; more throws `ToolCallLimitError` |
| `maxCost` | `number` | The most an ask may spend in US dollars; more throws `CostLimitError` |
| `endWith` | `string \| { tool, reminder }` | A tool the model must call before its turn ends (see [Ending With a Tool](tools.html#ending-with-a-tool)) |
| `stallGuard` | `{ repeats, noProgress, progress }` | Stop a tool loop that is going nowhere with `StalledError` (see [Stall Guard](tools.html#stall-guard)) |
| `keepToolResults` | `number` | Send only the most recent tool results in full (between N and 2N); older ones become a placeholder |
| `assumeModelExists` | `boolean` | Skip registry validation for custom/unlisted models |
| `middlewares` | `Middleware[]` | Middlewares for observation or correction <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.6em; font-weight: 600; vertical-align: middle;">v1.15.0+</span> |

---

## 🛡️ Robust Agents with Self-Correction <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.15.0+</span>

Even the best models sometimes hallucinate invalid tool arguments or malformed JSON. You can make your agents robust by adding the `SchemaSelfCorrection` middleware.

When validation fails, the agent will catch the error, provide feedback to the model, and retry automatically—all encapsulated within the `ask()` call.

```typescript
import { Agent, SchemaSelfCorrection, z } from "@node-llm/core";

class ReliableAgent extends Agent {
  static model = "claude-sonnet-5-6";
  
  // Use a Zod schema for structured answers
  static schema = z.object({
    analysis: z.string(),
    confidence: z.number()
  });

  // Attach correction middleware
  static middlewares = [
    SchemaSelfCorrection({ maxRetries: 3 })
  ];
}
```

---

## Agents with Tools

Register tools on an agent class:

```typescript
import { Agent, Tool, z, createLLM } from "@node-llm/core";

class CalculatorTool extends Tool {
  name = "calculator";
  description = "Performs arithmetic operations";
  schema = z.object({
    a: z.number(),
    b: z.number(),
    operation: z.enum(["add", "subtract", "multiply", "divide"])
  });

  async execute({ a, b, operation }: { a: number; b: number; operation: "add" | "subtract" | "multiply" | "divide" }) {
    const ops = { add: a + b, subtract: a - b, multiply: a * b, divide: a / b };
    return { result: ops[operation] };
  }
}

class MathAgent extends Agent {
  static model = "gpt-6.2-sol";
  static instructions = "Use the calculator tool to solve math problems.";
  static tools = [CalculatorTool];
}

const llm = createLLM({ provider: "openai" });
const agent = new MathAgent({ llm });
await agent.ask("What is 15 multiplied by 7?"); // Uses the tool automatically
```

---

## Model Routing Agent

Route requests to the best model for the job:

```typescript
import { Agent, Tool, z, createLLM } from "@node-llm/core";

class ClassifierTool extends Tool {
  name = "classify_task";
  description = "Classifies the task type";
  schema = z.object({ query: z.string() });

  async execute({ query }: { query: string }) {
    const response = await createLLM({ provider: "openai" })
      .chat("gpt-6-luna")
      .system("Classify as: code, creative, or factual. One word only.")
      .ask(query);
    return { taskType: response.content.toLowerCase().trim() };
  }
}

class SmartRouter extends Agent {
  static model = "gpt-6.2-sol";
  static instructions = "Classify the task, then route to the appropriate specialist.";
  static tools = [ClassifierTool];
}

const llm = createLLM({ provider: "openai" });
const router = new SmartRouter({ llm });
await router.ask("Write a poem about the ocean");
```

---

## Model per Step (`routeModel`) <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.23.0+</span>

An agent can send routine steps to an economical model and keep its main model for decisions. `routeModel` runs before every request of an ask and returns the model for it, or nothing for the agent's own model:

```ts
const ROUTINE = new Set(["click", "fill", "select"]);

class Explorer extends Agent {
  static model = "claude-opus-5-6";
  static promptCache = true;
  static tools = [Click, Fill, Select, Check, Finish];
  static routeModel = ({ toolCalls }) =>
    toolCalls.length > 0 && toolCalls.every((call) => ROUTINE.has(call.function.name))
      ? "claude-haiku-5-5"
      : undefined;
}
```

The function gets `{ turn, toolCalls, messages, model }`: `turn` is 0 for the ask's first request, `toolCalls` are the calls whose results this request sends, and `model` is the agent's own. It works for `ask()` and `stream()`, on chats too (`llm.chat(model, { routeModel })`).

- **Same provider.** Return a model of the agent's provider. Validation of tools, vision and schemas uses the agent's own model, so route only to models that support what the agent uses.
- **Prompt caching keeps working.** Each request is cached as usual; each model keeps its own cache, so a model's next request reuses the prefix it last sent.
- **Each request's model is recorded.** `afterResponse` hooks get the model and cost of each request; what `ask()` returns has `usageByModel`, the ask's usage per model; `@node-llm/orm` records each request row with its model.

## RAG Agent (Retrieval-Augmented Generation)

Combine vector search with LLM generation:

```typescript
import { Agent, Tool, z, createLLM } from "@node-llm/core";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

class KnowledgeSearchTool extends Tool {
  name = "search_knowledge";
  description = "Searches internal documents for relevant context";
  schema = z.object({ query: z.string().describe("What to search for") });

  async execute({ query }: { query: string }) {
    const embedding = await createLLM({ provider: "openai" }).embed(query);
    const docs = await prisma.$queryRaw`
      SELECT title, content FROM documents
      ORDER BY embedding <-> ${embedding.vector}::vector LIMIT 3
    `;
    return docs.map((d: { title: string; content: string }) => `[${d.title}]: ${d.content}`).join("\n\n");
  }
}

class RAGAgent extends Agent {
  static model = "gpt-6.2-sol";
  static instructions = "Answer questions using the knowledge search tool. Cite sources.";
  static tools = [KnowledgeSearchTool];
}

const llm = createLLM({ provider: "openai" });
const agent = new RAGAgent({ llm });
await agent.ask("What's our vacation policy?");
```

See the [HR Chatbot Example](https://github.com/node-llm/node-llm/tree/main/examples/applications/hr-chatbot-rag) for a complete RAG implementation.

---

## Subagents <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.22.0+</span>

Some tasks take a long search: twenty help center articles read to answer one question. Run that in the support agent and every article stays in its conversation. Hand it to another agent instead. A subagent works in its own conversation, and only its answer comes back.

An agent class goes wherever a tool goes. Give it a `description` so the calling model knows when to use it:

```typescript
class ResearchAgent extends Agent {
  static model = "gpt-6-luna";
  static description = "Researches a question across the help center and reports back with links";
  static instructions = "Read every relevant article before you answer. Cite each one.";
  static tools = [SearchDocs];
}

class SupportAgent extends Agent {
  static model = "gpt-6.2-sol";
  static tools = [LookupOrder, ResearchAgent];
}
```

- **Name:** the model calls it as `research_agent`, the class name in snake_case. Set `static agentName`, or `name` in `defineAgent()`, to choose another. An agent from `defineAgent()` needs one, since its class has no name.
- **Call:** the model sends a `task`, written to stand on its own, since the subagent can't see the calling conversation. Each call runs a new instance of the agent and returns the content of its last answer.
- **Inputs:** the model can also fill the agent's declared `inputs`. Fix some yourself with `toTool()`, and the model fills only the rest:

```typescript
static tools = (inputs) => [BillingAgent.toTool({ customer: inputs.customer })];
```

- **Instance:** a subagent runs on the calling agent's `llm` instance, so it uses the same keys and settings. Pass `{ llm }` as the second argument to `toTool()` to choose another.
- **Plain chats:** `chat.withTool(ResearchAgent)` works too, on the default `NodeLLM` instance.
- **Usage:** the subagent's tokens and cost count toward the calling ask's `usage` and `maxCost`, and the calling chat's `totalUsage`.

---

## Lead and Workers (Fan-Out) <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.23.0+</span>

A lead agent can send several workers at once, each on its own task in its own conversation, and merge what they found. Give the lead `agentsTool()` and the model chooses the tasks:

```ts
import { Agent, agentsTool } from "@node-llm/core";
import { z } from "zod";

class LookAgent extends Agent {
  static model = "claude-haiku-5-5";
  static description = "Looks at one area of the app and lists its pages and forms";
  static inputs = ["area"];
  static schema = z.object({ pages: z.array(z.string()), forms: z.array(z.string()) });
  static tools = [OpenPage, ReadPage];
}

class LeadAgent extends Agent {
  static model = "claude-opus-5-6";
  static maxCost = 2; // covers the lead and every worker
  static tools = [agentsTool({ agents: { look: LookAgent }, concurrency: 3, maxTasks: 4 })];
}
```

The tool returns JSON with one entry per worker: `{ name, agent, status, content, data, cost, error }`, where `status` is `done`, `failed` or `cancelled` and `data` is the worker's answer parsed by its schema.

To send workers from your own code (inside a tool, or anywhere), use `runAgents()`:

```ts
import { runAgents } from "@node-llm/core";

const run = await runAgents(
  [
    { agent: LookAgent, task: "Look at the checkout", inputs: { area: "checkout" }, maxCost: 0.5 },
    { agent: LookAgent, task: "Look at the account pages", inputs: { area: "account" } }
  ],
  { concurrency: 2, maxCost: 1, signal }
);

for (const result of run.results) {
  console.log(result.name, result.status, result.data, result.usage, result.cost);
}
console.log(run.cost); // all workers together
```

| Option | What it does |
| :--- | :--- |
| `concurrency` | Workers running at once. Default 4. |
| `maxCost` | The most all workers together may spend. A job's own `maxCost` caps that worker. |
| `failFast` | Cancel the others when one fails. Off by default: a failure is reported and the rest carry on. |
| `signal` | Cancels every worker. |
| `llm` | The NodeLLM instance workers run on. |

Started from a tool, the workers are that ask's subagents, as with `toTool()`: their spending counts toward its `usage`, `usageByModel` and `maxCost`, and the lead's `totalUsage`, they stop once it reaches its limit, and they are cancelled with it (its `signal`). Their results come back in the order given, with each one's `usage` and `cost`, whether it finished or not.

The lead sees every worker's request with two hooks, for example to record or limit spending:

```ts
lead.afterSubagentResponse(({ usage, model, provider, latency, depth }) => record(usage));
lead.beforeSubagentRequest(() => {
  if (overBudget()) throw new Error("Budget reached"); // stops the worker with this error
});
```

With `@node-llm/orm`, sessions and chats record each worker's request under the answer being written, and a store's `createRequest` returning `{ stop }` stops the workers too (`StoppedByStoreError`).

## Multi-Agent Collaboration

Compose specialized agents for complex workflows:

```typescript
import { Agent, createLLM } from "@node-llm/core";

class ResearchAgent extends Agent {
  static model = "gemini-flash-latest";
  static instructions = "List 5 key facts about the topic. Be concise.";
}

class WriterAgent extends Agent {
  static model = "claude-sonnet-5-6";
  static instructions = "Write a compelling article from the provided research notes.";
}

// Orchestrator: directly coordinates sub-agents
async function researchAndWrite(topic: string) {
  // Step 1: Research
  const researcher = new ResearchAgent({ 
    llm: createLLM({ provider: "gemini" }) 
  });
  const facts = await researcher.ask(`Research: ${topic}`);
  
  // Step 2: Write
  const writer = new WriterAgent({ 
    llm: createLLM({ provider: "anthropic" }) 
  });
  const article = await writer.ask(`Write an article from these facts:\n\n${facts}`);
  
  return article;
}

// Usage
const result = await researchAndWrite("TypeScript 6 features");
console.log(result);
```

**Why not wrap in tools?** Direct orchestration is clearer when you control the workflow. Use tools only when the LLM needs to decide *when* to call sub-agents dynamically.

---

## Structured Output

Agents support structured output via Zod schemas:

```typescript
import { Agent, z, createLLM } from "@node-llm/core";

const SentimentSchema = z.object({
  sentiment: z.enum(["positive", "negative", "neutral"]),
  confidence: z.number(),
  keywords: z.array(z.string())
});

// Agent<Inputs, Output>: the schema's type is the second type argument.
class SentimentAnalyzer extends Agent<Record<string, any>, z.infer<typeof SentimentSchema>> {
  static model = "gpt-6.2-sol";
  static instructions = "Analyze the sentiment of the given text.";
  static schema = SentimentSchema;
}

const llm = createLLM({ provider: "openai" });
const analyzer = new SentimentAnalyzer({ llm });
const result = await analyzer.ask("I love this product!");
console.log(result.data.sentiment); // "positive" - typed and validated
```

A class's `static schema` can't type `result.data` by itself, because TypeScript doesn't let a base class read a subclass's static properties, so pass the schema's type as the second type argument. `defineAgent()` infers it from `schema`:

```typescript
const SentimentAgent = defineAgent({
  model: "gpt-6.2-sol",
  instructions: "Analyze the sentiment of the given text.",
  schema: SentimentSchema
});

const { data } = await new SentimentAgent({ llm }).ask("I love this product!");
console.log(data.sentiment); // typed from SentimentSchema
```

---

## Inline Definition with `defineAgent()`

For quick one-off agents without creating a class:

```typescript
import { defineAgent, createLLM } from "@node-llm/core";

const QuickAgent = defineAgent({
  model: "gpt-6-luna",
  instructions: "You are a helpful assistant."
});

const llm = createLLM({ provider: "openai" });
const agent = new QuickAgent({ llm });
await agent.ask("Hello!");
```

---

## Agent Inheritance

Agents support class inheritance for specialization:

```typescript
class BaseAgent extends Agent {
  static model = "gpt-6.2-sol";
  static thinking = { effort: "high" } as const;
}

class CodeReviewer extends BaseAgent {
  static instructions = "Review code for bugs and suggest improvements.";
}

class SecurityReviewer extends BaseAgent {
  static instructions = "Review code for security vulnerabilities.";
}
```

---

## Instance Overrides

Override static properties at instantiation:

```typescript
const agent = new AssistantAgent({
  llm,
  model: "gpt-6-luna", // Override the static model
  maxTokens: 500       // Override the static limit
});
```

---

## Lazy Configuration & Dynamic Inputs <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.12.0+</span>

For agents that need to adapt based on runtime context (e.g., current user, workspace, or environment), `Agent` supports **lazy evaluation** of instructions and tools.

### Defining Lazy Behavior

Instead of static strings or arrays, use functions that receive a typed `inputs` object:

```typescript
interface WorkContext {
  userName: string;
  workspace: string;
}

class WorkAssistant extends Agent<WorkContext> {
  static model = "gpt-6.2-sol";

  // Dynamic instructions resolved at runtime
  static instructions = (inputs: WorkContext) => 
    `You are helping ${inputs.userName} in the ${inputs.workspace} workspace.`;

  // Dynamic tools resolved at runtime
  static tools = (inputs: WorkContext) => [
    new SearchDocs({ scope: inputs.workspace })
  ];
}
```

### Passing Inputs

You can provide inputs during instantiation or at the turn level (via `ask` or `stream`):

```typescript
// Option A: At instantiation
const agent = new WorkAssistant({
  inputs: { userName: "Alice", workspace: "hr" }
});
await agent.ask("What is my salary?");

// Option B: At the request level (Explicit context)
const assistant = new WorkAssistant();
await assistant.ask("Hello", {
  inputs: { userName: "Bob", workspace: "general" }
});
```

### Why use Lazy Evaluation?

1.  **Cleaner Controllers:** No more string concatenation in your service objects or API handlers.
2.  **Type Safety:** Define your `inputs` interface once and get full autocomplete.
3.  **Code Sovereignty:** Business logic (how to scope a tool) stays inside the Agent class, not scattered across your app.

---

## Telemetry Hooks <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.11.0+</span>

Agent telemetry hooks provide declarative observability for production agents. They enable debugging, cost auditing, latency tracking, and integration with monitoring systems—without cluttering your agent logic.

### Available Hooks

| Hook | When Fired | Use Cases |
|:-----|:-----------|:----------|
| `onStart(context)` | Agent session begins | Request logging, session initialization |
| `onThinking(thinking, result)` | Model generates reasoning trace | Debug extended thinking (Claude, Gemini, DeepSeek) |
| `onToolStart(toolCall)` | Tool execution starts | Latency tracking, audit trails |
| `onToolEnd(toolCall, result)` | Tool execution completes | Performance metrics, result logging |
| `onToolError(toolCall, error)` | Tool execution fails | Error tracking, alerting |
| `onComplete(result)` | Agent turn finishes | Cost logging, response analytics |

### Basic Example

```typescript
import { Agent, Tool, z } from "@node-llm/core";

class WeatherTool extends Tool {
  name = "get_weather";
  description = "Get current weather for a city";
  schema = z.object({ city: z.string() });

  async execute({ city }: { city: string }) {
    return `Sunny, 25°C in ${city}`;
  }
}

class ObservableAgent extends Agent {
  static model = "gpt-6.2-sol";
  static tools = [WeatherTool];
  
  static onStart(context) {
    console.log(`[Agent] Started with ${context.messages.length} messages`);
  }

  static onToolStart(toolCall) {
    console.log(`[Tool] ${toolCall.function.name} started`);
    console.time(`tool-${toolCall.id}`);
  }

  static onToolEnd(toolCall, result) {
    console.timeEnd(`tool-${toolCall.id}`);
  }

  static onComplete(result) {
    console.log(`[Agent] Complete. Tokens: ${result.total_tokens}`);
  }
}
```

### Production Monitoring

Track costs and latency in production:

```typescript
import { Agent } from "@node-llm/core";
import { metrics } from "./monitoring";

class ProductionAgent extends Agent {
  static model = "gpt-6.2-sol";
  
  static onStart(context) {
    metrics.increment("agent.requests");
  }

  static onToolError(toolCall, error) {
    metrics.increment(`tool.${toolCall.function.name}.errors`);
    console.error(`Tool ${toolCall.function.name} failed:`, error);
  }

  static onComplete(result) {
    metrics.gauge("agent.cost", result.usage.cost);
    metrics.gauge("agent.tokens", result.total_tokens);
  }
}
```

### Debug Extended Thinking

For models that return their thinking as text, such as Claude, Gemini and DeepSeek. OpenAI's models return only a token count:

```typescript
class ThinkingAgent extends Agent {
  static model = "claude-sonnet-5-6";
  static thinking = { effort: "high" } as const;
  
  static onThinking(thinking, result) {
    console.log("🧠 Reasoning:", thinking.text);
    console.log(`Thinking tokens: ${thinking.tokens}`);
  }
}
```

### Async Hooks

All hooks support async operations:

```typescript
class AuditedAgent extends Agent {
  static model = "gpt-6.2-sol";
  
  static async onComplete(result) {
    await db.metrics.create({
      model: result.model,
      tokens: result.total_tokens,
      cost: result.usage.cost
    });
  }
}
```

---

## Agent Persistence with @node-llm/orm <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v0.5.0+</span>

For long-running agents that need to persist conversations across requests (e.g., support tickets, chat sessions), use `AgentSession` from `@node-llm/orm`.

```bash
npm install @node-llm/orm @prisma/client@6
npm install -D prisma@6
```

### Create & Resume Sessions

```typescript
import { Agent, Tool, z, createLLM } from "@node-llm/core";
import { createAgentSession, loadAgentSession } from "@node-llm/orm/prisma";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const llm = createLLM({ provider: "openai" });

// Define agent (configuration lives in code). The session metadata is the
// agent's input type.
class SupportAgent extends Agent<{ userId: string; ticketId: string }> {
  static model = "gpt-6.2-sol";
  static instructions = "You are a helpful support agent.";
  static tools = [LookupOrderTool, CancelOrderTool];
}

// Create a persistent session
const session = await createAgentSession(prisma, llm, SupportAgent, {
  metadata: { userId: "user_123", ticketId: "TKT-456" }
});

await session.ask("Where is my order #789?");
console.log(session.id); // "abc-123" - save this to resume later

// Resume in a later request, or after a restart: earlier turns' tool calls come back too
const resumed = await loadAgentSession(prisma, llm, SupportAgent, "abc-123");
await resumed?.ask("Can you cancel it?");
```

See [Resuming After a Restart](../orm/prisma.html#resuming-after-a-restart) for a run that stopped part way.

### The "Code Wins" Principle

When you resume a session, the agent uses **current code configuration** but **database history**:

| Aspect | Source | Rationale |
|:-------|:-------|:----------|
| Model | Agent class | Immediate upgrades when you deploy |
| Tools | Agent class | Only code can execute functions |
| Instructions | Agent class | Deploy prompt fixes immediately |
| History | Database | Sacred, never modified |

This means if you deploy an upgrade (new model, better prompt), all resumed sessions get the improvement automatically.

### Prisma Schema

Add `LlmAgentSession` to your schema:

```prisma
model LlmAgentSession {
  id         String   @id @default(uuid())
  agentClass String   // Validated on load (e.g., 'SupportAgent')
  chatId     String   @unique
  metadata   Json?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  chat       LlmChat  @relation(fields: [chatId], references: [id], onDelete: Cascade)

  @@index([agentClass])
  @@index([createdAt])
}

model LlmChat {
  // ... existing fields
  agentSession LlmAgentSession?
}
```

See the [@node-llm/orm documentation](https://node-llm.eshaiju.com/orm/prisma) for full details.

---

## Next Steps

- [Tool Calling Guide](tools.html) — Deep dive on tool patterns and safety
- [Agentic Workflows](../advanced/agentic-workflows.html) — Advanced patterns like parallel execution and supervisor patterns
- [HR Chatbot RAG](https://github.com/node-llm/node-llm/tree/main/examples/applications/hr-chatbot-rag) — Full RAG implementation
