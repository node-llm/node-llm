---
layout: default
title: Roadmap
nav_order: 99
---

# 🗺️ Project Roadmap

NodeLLM is evolving to support more complex AI-native Node.js applications.

---

### ✅ RECENTLY RELEASED
{: .no_toc }

- **[Lead & Worker Subagents (`runAgents`, `agentsTool`, `Agent.toTool`)](/core-features/agents)**: Parallel multi-agent fan-out with shared `maxCost` and `AbortSignal` propagation, depth limits, and `beforeSubagentRequest`/`afterSubagentResponse` hooks (`1.22.0`–`1.23.1`).
- **[Per-Step Model Routing (`routeModel`) & `usageByModel`](/core-features/chat)**: Route each turn of `ask()` or `stream()` dynamically across models while keeping prompt caching and per-model usage tracking (`1.23.0`).
- **[Model Fallbacks & Network Retry](/advanced/error-handling)**: `chat.withFallbacks()` with `onFallback` middleware hooks, fallback-safe capability filtering, and automatic `NetworkError` retries (`1.20.0`–`1.22.0`).
- **[Context Budgets, Stall Guard & `endWith`](/core-features/tools)**: Per-result/per-request `contextBudget` trimming, `stallGuard` loop detection, `toolConcurrency` caps, `defer: true` tool search, and `endWith` tool enforcement (`1.20.0`–`1.22.0`).
- **[Anthropic Structured Outputs & Readable Schema Errors](/core-features/structured_output)**: Native `output_config.format` on Claude models plus concise one-line `ZodError` messages for `SchemaSelfCorrection` (`1.22.0`).
- **[Security Hardening & Redaction](/advanced/security)**: SSRF/private-network guards (`fileSecurity`, `apiBaseSecurity`), secret file blocking, log redaction (`redactForLog`), and `PIIMaskMiddleware` tool-result/output masking (`1.22.0`).
- **[OpenTelemetry Tracing](/monitor/otel)**: Built-in `OpenTelemetry` middleware emitting GenAI semantic-convention spans across chat, embeddings, tools, and fallbacks (`1.20.0`–`1.21.0`).
- **[ORM & MCP Hardening](/orm/prisma)**: Subagent request tracking, `listToolCalls`, `StoppedByStoreError`, secret redaction in `@node-llm/orm`, and MCP sampling guards / Unicode sanitization in `@node-llm/mcp` (`0.4.0`, `0.11.0`–`0.12.0`).

---

## 🚀 Future Priorities

### 🧠 High-Level Orchestration
**Managed Chain-of-Thought Patterns.**

Beyond simple chat loops, we are building structured orchestration patterns for complex multi-step reasoning:
- **Planner/Executor Loops**: Automated sub-task decomposition.

### 🧪 Evaluation Framework
**Integration Testing for AI.**

Measuring the quality of non-deterministic LLM outputs is hard. We are exploring a lightweight evaluation toolkit to help developers:
- **Snapshot Testing**: Lock down expected behaviors.
- **Prompt Regression Detection**: Ensure new model versions don't break your specialized instructions.

### 📂 Expanded Example Library

We learn by doing. We will double down on high-quality, full-stack reference implementations covering:

- **RAG Knowledge Base**: A verified pattern for "Chat with your Docs".
- **Voice Interface**: Real-time audio-in/audio-out.
- **Local-First Agent**: Zero-latency offline agents using Ollama + Llama 3.

---

## 🛡️ Ongoing

- **Security First**: Continued investment in Context Isolation, PII hooks, and adversarial defense.
- **Small Dependency Footprint**: Keeping `@node-llm/core` minimal (currently only `zod` and `zod-to-json-schema`) while isolating heavy integrations in separate packages (e.g. `@node-llm/orm`, `@node-llm/mcp`).
