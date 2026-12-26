# NodeLLM Examples

Runnable examples of what you can build with NodeLLM.

## 🚀 Starters

Create a small, runnable project in one command:

```bash
npx create-nodellm-app my-agent
```

| Template | What it shows |
| --- | --- |
| [`tool-agent`](../packages/create-nodellm-app/templates/tool-agent) | A command-line agent that calls your own tools |
| [`streaming-api`](../packages/create-nodellm-app/templates/streaming-api) | An HTTP endpoint that streams answers as Server-Sent Events |
| [`cron-summarizer`](../packages/create-nodellm-app/templates/cron-summarizer) | A scheduled job that turns text into structured data |

## 🎯 Flagship Examples (Full Applications)

### 1. HR Chatbot with RAG & Streaming

A complete, production-ready Next.js application demonstrating the full NodeLLM stack: RAG, streaming, persistence with `@node-llm/orm`, and real-time chat.

![HR Chatbot](./applications/hr-chatbot-rag/hr-chatbot.png)

**Features:** Streaming responses, vector search, chat persistence, tool calling, JSON metadata, custom fields

**[View Example →](./applications/hr-chatbot-rag/)**

---

### 2. Brand Perception Checker

A full-stack application demonstrating multi-provider orchestration, tool calling, and structured outputs.

![Brand Perception Checker](./applications/brand-perception-checker/demo.png)

**[View Example →](./applications/brand-perception-checker/)**

---

## Available Provider Scripts

These standalone scripts demonstrate specific features of each provider.

- **DeepSeek**: `examples/scripts/deepseek/`
- **OpenAI**: `examples/scripts/openai/`
- **Anthropic**: `examples/scripts/anthropic/`
- **Gemini**: `examples/scripts/gemini/`
- **OpenRouter**: `examples/scripts/openrouter/`
- **Ollama**: `examples/scripts/ollama/`
- **Mistral**: `examples/scripts/mistral/`
- **xAI**: `examples/scripts/xai/`
- **Amazon Bedrock**: `examples/scripts/bedrock/`
- **Azure**: `examples/scripts/azure/`
- **MCP**: `examples/scripts/mcp/`
- **Core (Advanced)**: `examples/scripts/core/`

## Prerequisites

1.  **Environment Variables**: Ensure you have a `.env` file in the root of your project with the API keys for the providers you want to use:

    ```env
    OPENAI_API_KEY=your_openai_api_key
    DEEPSEEK_API_KEY=your_deepseek_api_key
    ANTHROPIC_API_KEY=your_anthropic_api_key
    GEMINI_API_KEY=your_gemini_api_key
    OPENROUTER_API_KEY=your_openrouter_api_key
    NODELLM_PROVIDER=openai # Required for NodeLLM Direct pattern
    ```

2.  **Build**: Before running examples, make sure the core package is built:
    ```bash
    pnpm install && pnpm --filter @node-llm/core build
    ```

## Configuration

Examples use one of three patterns:

1. **NodeLLM Direct** (simplest - uses environment variables):

```javascript
import { NodeLLM } from "@node-llm/core";
const chat = NodeLLM.chat("gpt-6.2-sol");
```

2. **createLLM()** (recommended - explicit configuration):

```javascript
import { createLLM } from "@node-llm/core";
const llm = createLLM({
  provider: "openai",
  openaiApiKey: process.env.OPENAI_API_KEY
});
const chat = llm.chat("gpt-6.2-sol");
```

3. **withProvider()** (advanced - runtime switching):

```javascript
import { NodeLLM } from "@node-llm/core";
const llm = NodeLLM.withProvider("openai", {
  openaiApiKey: process.env.OPENAI_API_KEY
});
```

See [Configuration Guide](../docs/getting_started/configuration.md) for full details.

---

## OpenAI Examples

### 1. Running All OpenAI Examples

To run the full suite of OpenAI examples:

```bash
./examples/scripts/openai/run.sh
```

### 2. Security & Resource Limits

- **Complete Security Config**: `node examples/scripts/openai/security/configuration.mjs`
- **Request Timeouts**: `node examples/scripts/openai/security/request-timeout.mjs`
- **Content Policy Hooks**: `node examples/scripts/openai/security/content-policy-hooks.mjs`
- **Tool Verification Policy**: `node examples/scripts/openai/security/tool-policies.mjs`

### 3. Running Individual OpenAI Examples

- **Basic Chat**: `node examples/scripts/openai/chat/basic.mjs`
- **Streaming**: `node examples/scripts/openai/chat/streaming.mjs`
- **Tools (Class-Based)**: `node examples/scripts/openai/chat/tools.mjs`
- **Tools (Raw JSON)**: `node examples/scripts/openai/chat/raw-json.mjs`
- **Reasoning**: `node examples/scripts/openai/chat/reasoning.mjs`
- **Vision**: `node examples/scripts/openai/multimodal/vision.mjs`
- **Transcription**: `node examples/scripts/openai/multimodal/transcribe.mjs`
- **Image Generation**: `node examples/scripts/openai/images/generate.mjs`

### 4. Advanced Core Patterns

- **Global Configuration**: `node examples/scripts/openai/core/configuration.mjs`
- **Support Agent Pattern**: `node examples/scripts/openai/core/support-agent.mjs`
- **Parallel Provider Scoring**: `node examples/scripts/openai/core/parallel-scoring.mjs`
- **Custom API Endpoints**: `node examples/scripts/openai/core/custom-endpoints.mjs`
- **Custom Provider Implementation**: `node examples/scripts/core/custom-provider.mjs`
- **Lazy Agent DSL (Dynamic Context)**: `node examples/scripts/core/agents/lazy.mjs`

---

## DeepSeek Examples

You can run DeepSeek examples individually using `node` or run the entire suite using the provided shell script.

### 1. Running All DeepSeek Examples

To run all available DeepSeek examples to verify functionality:

```bash
./examples/scripts/deepseek/run.sh
```

### 2. Running Individual DeepSeek Examples

- **Chat**: `node examples/scripts/deepseek/chat/basic.mjs`
- **Streaming**: `node examples/scripts/deepseek/chat/streaming.mjs`
- **Structured Output**: `node examples/scripts/deepseek/chat/structured.mjs`
- **Tools (Class-Based)**: `node examples/scripts/deepseek/chat/tools.mjs`
- **Tools (Raw JSON)**: `node examples/scripts/deepseek/chat/raw-json.mjs`
- **Reasoning**: `node examples/scripts/deepseek/chat/reasoning.mjs`
- **Vision**: `node examples/scripts/deepseek/multimodal/vision.mjs`
- **Model Info**: `node examples/scripts/deepseek/discovery/models.mjs`

### 3. Unsupported Features (Error Handling)

These scripts demonstrate that `NodeLLM` correctly raises errors for features not supported by DeepSeek (embeddings, image generation, moderation).

- `node examples/scripts/deepseek/embeddings/basic.mjs`
- `node examples/scripts/deepseek/images/generate.mjs`
- `node examples/scripts/deepseek/safety/moderation.mjs`

---

## Gemini Examples

### 1. Running All Gemini Examples

```bash
./examples/scripts/gemini/run.sh
```

### 2. Running Individual Gemini Examples

- **Basic Chat**: `node examples/scripts/gemini/chat/basic.mjs`
- **Tools (Class-Based)**: `node examples/scripts/gemini/chat/tools.mjs`
- **Tools (Raw JSON)**: `node examples/scripts/gemini/chat/raw-json.mjs`
- **Vision**: `node examples/scripts/gemini/multimodal/vision.mjs`
- **Embeddings**: `node examples/scripts/gemini/embeddings/create.mjs`

---

## Anthropic Examples

### 1. Running All Anthropic Examples

```bash
./examples/scripts/anthropic/run.sh
```

### 2. Running Individual Anthropic Examples

- **Basic Chat**: `node examples/scripts/anthropic/chat/basic.mjs`
- **Tools (Class-Based)**: `node examples/scripts/anthropic/chat/tools.mjs`
- **Tools (Raw JSON)**: `node examples/scripts/anthropic/chat/raw-json.mjs`
- **Streaming Tools**: `node examples/scripts/anthropic/chat/streaming-tools.mjs`

---

## OpenRouter Examples

### 1. Running All OpenRouter Examples

```bash
./examples/scripts/openrouter/run.sh
```

### 2. Running Individual OpenRouter Examples

- **Basic Chat**: `node examples/scripts/openrouter/chat/basic.mjs`
- **Streaming**: `node examples/scripts/openrouter/chat/streaming.mjs`
- **Tools**: `node examples/scripts/openrouter/chat/tools.mjs`
- **Reasoning**: `node examples/scripts/openrouter/chat/reasoning.mjs`
- **Embeddings**: `node examples/scripts/openrouter/embeddings/create.mjs`

---

## MCP (Model Context Protocol) Examples

Model Context Protocol integration lets LLMs use external tools and resources like filesystems, databases, and APIs through standardized MCP servers.

### 1. Core MCP Examples

**Basic Tool Usage:**
- `npx tsx examples/scripts/mcp/core-explorer/chat-with-mcp.ts` - One server's tools in a chat
- `npx tsx examples/scripts/mcp/sqlite/db-agent.ts` - SQLite database operations

**Multi-Server Integration:**
- `npx tsx examples/scripts/mcp/core-explorer/manual-bridge.ts` - Combine multiple tools manually

### 2. Agent Flow Examples (Advanced)

These examples demonstrate sophisticated agent patterns with MCP tools:

**Multi-Tool Agent** (`examples/scripts/mcp/agent-flow/multi-tool-agent.ts`):
- Combines multiple MCP servers (filesystem + database)
- Agent autonomously chooses which tools to use
- Perfect for: complex reasoning, cross-domain analysis

```bash
npx tsx examples/scripts/mcp/agent-flow/multi-tool-agent.ts
```

**Step-by-Step Agent** (`examples/scripts/mcp/agent-flow/step-agent.ts`):
- Structured workflow with explicit step tracking
- Audit trail and visibility into agent reasoning
- Perfect for: orchestrated processes, explainable workflows

```bash
npx tsx examples/scripts/mcp/agent-flow/step-agent.ts
```

[See Agent Flow README for detailed patterns →](./scripts/mcp/agent-flow/README.md)

### 3. MCP Server Requirements

For MCP examples to work, you need:
- **Filesystem MCP**: Built into examples (via `@modelcontextprotocol/server-filesystem`)
- **SQLite MCP**: `uvx mcp-server-sqlite` (installed on-demand)
- **OpenAI API Key**: Set in `OPENAI_API_KEY` environment variable

### 4. Available MCP Servers

NodeLLM can connect to any MCP server. Popular options:
- `@modelcontextprotocol/server-filesystem` - File operations
- `mcp-server-sqlite` - SQLite database operations
- `mcp-server-fetch` - Reads web pages
- `mcp-server-git` - Git repository operations

[Explore MCP Directory →](https://github.com/modelcontextprotocol/servers)

---

## Troubleshooting

- **API Key Error**: Ensure the relevant API key (e.g., `DEEPSEEK_API_KEY` or `OPENAI_API_KEY`) is set in your `.env` file.
- **Build Errors**: Run `pnpm --filter @node-llm/core build` if you recently changed core code.
- **Rate Limits**: Providers have rate limits. If scripts fail with 429 errors, wait a moment and try again. The runner scripts include delays to mitigate this.
