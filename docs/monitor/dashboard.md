---
layout: default
title: Dashboard
parent: Monitor & Observability
nav_order: 2
permalink: /monitor/dashboard
description: Built-in web dashboard for visualizing LLM usage, costs, and performance metrics.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">@node-llm/monitor</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

![Dashboard Metrics View](/assets/images/monitor/dashboard-overview.png)

![Token Analytics](/assets/images/monitor/dashboard-tokens.png)

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Overview

The dashboard shows what your app's LLM calls cost, how long they took and what they said. It runs **inside your application**, as a middleware or route handler, with no outside service.

It provides:
- **Real-time Metrics**: Costs, token usage, and latency.
- **Trace Explorer**: Inspect full request/response payloads.
- **Provider Breakdown**: Compare models and providers.
- **Time-Series Analysis**: Visual trends over time.
- **Self-Repair Tracking**: Observe LLM self-correction efficiency.

---

## 🛠 Self-Repair Observability

The dashboard includes first-class support for observing **Schema Self-Correction**. When an agent encounters a validation error (e.g., Zod error, Tool format mismatch) and automatically repairs it, the monitor captures the "Correction Rounds" required.

![Self-Correction Dashboard Card](/assets/images/monitor/dashboard-overview.png)

### Features:
- **Correction Counter**: See the total number of automated repairs managed by your system across the selected time range.
- **Trace Badges**: Requests that required correction are clearly marked with a ✨ **Self-Corrected (N)** badge in the trace explorer, where `N` is the number of repair rounds.
- **Repair History**: Drill down into any trace to see the specific sequence of failures that led to the final successful repair.

![Trace List with Badges](/assets/images/monitor/traces-badges.png)

---

## Integration

### Express (Recommended)

The easiest way to integrate the dashboard is using the `api()` method on your monitor instance:

```typescript
import express from "express";
import { Monitor } from "@node-llm/monitor";

const app = express();
const monitor = Monitor.memory();

// Dashboard handles its own routing under basePath
app.use(monitor.api({ basePath: "/monitor" }));

app.listen(3333, () => {
  console.log("Dashboard at http://localhost:3333/monitor");
});
```

### Manual Integration (Non-Express)

For standard Node.js HTTP servers or custom mount logic, use the `MonitorDashboard` class directly:

```typescript
import { createServer } from "node:http";
import { MemoryAdapter } from "@node-llm/monitor";
import { MonitorDashboard } from "@node-llm/monitor/ui";

const store = new MemoryAdapter();
const dashboard = new MonitorDashboard(store, { basePath: "/monitor" });

const server = createServer(async (req, res) => {
  await dashboard.handleRequest(req, res);
});

server.listen(3333);
```

### Next.js App Router

Use `createMonitoringRouter` to create a standard Web API route handler:

```typescript
// app/api/monitor/[...path]/route.ts
import { PrismaClient } from "@prisma/client";
import { PrismaAdapter } from "@node-llm/monitor";
import { createMonitoringRouter } from "@node-llm/monitor/ui";

const prisma = new PrismaClient();
const adapter = new PrismaAdapter(prisma);

const { GET, POST } = createMonitoringRouter(adapter, {
  basePath: "/api/monitor",
});

export { GET, POST };
```

For the UI pages, you can either serve them via this API route (SPAs) or build a custom page that consumes these endpoints.

---

## Configuration

The dashboard factories accept an options object:

```typescript
interface MonitorDashboardOptions {
  /** Base path for mounting. Default: "/monitor" */
  basePath?: string;
  
  /** CORS configuration for API endpoints */
  cors?: boolean | string | string[] | { origin: string | string[]; credentials?: boolean };
  
  /** Polling interval (ms) for the UI. Default: 5000 */
  pollInterval?: number;

  /** Enable debug logging. Default: false */
  debug?: boolean;

  /** Internationalization configuration */
  i18n?: {
    /** Custom dashboard title */
    title?: string;
    /** Supported languages (e.g. ['en', 'ar']) */
    supportedLngs?: string[];
    /** Default language */
    lng?: string;
    /** Fallback language */
    fallbackLng?: string;
  };
}
```

For example, to restrict the dashboard to English and Arabic and set Arabic as the default:

```typescript
app.use(monitor.api({
  basePath: "/monitor",
  i18n: { supportedLngs: ["en", "ar"], lng: "ar" }
}));
```

### Authentication

The dashboard has no sign-in of its own, and it can show prompts and answers. Put your own in front of it before you deploy:

```typescript
import { createMonitorMiddleware } from "@node-llm/monitor";
import { basicAuth } from "./auth-middleware"; // your own

// Protect the dashboard route
app.use("/monitor", basicAuth);
app.use(createMonitorMiddleware(store, { basePath: "/monitor" }));
```

---

## Standalone Server

If you prefer to run the dashboard as a separate service (e.g., to view production logs locally), you can create a simple server script:

```typescript
// dashboard-server.ts
import { createServer } from "node:http";
import { FileAdapter } from "@node-llm/monitor";
import { MonitorDashboard } from "@node-llm/monitor/ui";

const adapter = new FileAdapter("./production-logs.json");
const dashboard = new MonitorDashboard(adapter, { basePath: "/" });

const server = createServer(async (req, res) => {
  await dashboard.handleRequest(req, res);
});

server.listen(3333, () => {
  console.log("Dashboard at http://localhost:3333");
});
```

---

## API Endpoints

The dashboard backend exposes these endpoints (relative to your `basePath`):

| Endpoint | Method | Description | Params |
|----------|--------|-------------|--------|
| `/api/stats` | GET | Aggregate statistics | `from` (Date) |
| `/api/metrics` | GET | Time-series data for charts | `from` (Date) |
| `/api/traces` | GET | List of request traces | `limit`, `offset` |
| `/api/events` | GET | Detailed events for a request | `requestId` (Required) |

### Example Query

```bash
# Get traces
curl "http://localhost:3333/monitor/api/traces?limit=10"

# Get specific request details
curl "http://localhost:3333/monitor/api/events?requestId=req_12345"
```


