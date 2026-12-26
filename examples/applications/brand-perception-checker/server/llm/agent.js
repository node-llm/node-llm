import { systemAuditCore, anthropic } from "./providers.js";
import { PerceptionSchema, MarketSchema } from "./schema.js";
import { SerpTool } from "./tools/serp.tool.js";
import { logExecutionStep } from "./utils.js";
import { calculateAlignment, createResilientIntrinsicFallback } from "./logic.js";
import { MCP } from "@node-llm/mcp";
import path from "path";
import {
  INTRINSIC_ANALYSIS_PROMPT,
  MARKET_SYNTHESIS_PROMPT,
  STREAMING_NARRATIVE_PROMPT,
  MARKET_ANALYST_INSTRUCTIONS
} from "./prompts.js";
import { productionMiddlewares } from "./middlewares.js";

/**
 * Stage 1: Intrinsic Latent Analysis
 * Queries multiple providers without external tools to extract training-data weights.
 */
export async function getIntrinsicPerception(brandName) {
  logExecutionStep("tracing", `Starting latent analysis for ${brandName}`);

  const entries = [
    { provider: "openai", model: "gpt-6.2-sol", instance: systemAuditCore },
    { provider: "anthropic", model: "claude-haiku-5-5", instance: anthropic }
  ];

  const results = await Promise.all(
    entries.map(async (m) => {
      try {
        const chat = m.instance
          .chat(m.model, { middlewares: productionMiddlewares })
          .withSchema(PerceptionSchema)
          .withTemperature(0);

        const response = await chat.ask(INTRINSIC_ANALYSIS_PROMPT(brandName));
        const parsed = response.parsed || {};
        return {
          provider: m.provider,
          model: m.model,
          sentiment: "neutral",
          positioning: "emerging",
          core_values: [],
          risk_mentions: [],
          ...parsed,
          usage: response.usage
        };
      } catch (err) {
        console.error(`[Audit] NODE_FAILURE: ${m.model} - ${err.message}`);
        return createResilientIntrinsicFallback(m.provider, m.model, err.message);
      }
    })
  );

  return results.filter((r) => !r.error);
}

/**
 * Stage 2: Synthesis Agent
 * Orchestrates tools to validate latent data against live market telemetry.
 */
export async function getMarketAudit(brandName) {
  try {
    logExecutionStep("mcp_bridge", `Initializing MCP Protocol Bridge`);

    // 1. Initialize MCP Context for internal knowledge
    const dataPath = path.resolve(process.cwd(), "data");
    let guidelinesContent = "No internal guidelines found.";

    try {
      const fsMcp = await MCP.connect({
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", dataPath]
      });

      // Infrastructure Monitoring: Capture server-side events
      fsMcp.on("log", (msg) => logExecutionStep("mcp_server_log", `[FS] ${msg}`));
      fsMcp.on("notification", (notif) => logExecutionStep("mcp_protocol", `[FS] ${notif.method}`));
      fsMcp.on("error", (err) => logExecutionStep("mcp_error", `[FS] ${err.message}`));

      const resources = await fsMcp.discoverResources();
      const guidelinesRes = resources.find(r => r.name.toLowerCase().includes("brand-guidelines"));
      
      if (guidelinesRes) {
        logExecutionStep("mcp_resource", `Reading internal guidelines: ${guidelinesRes.name}`);
        const resData = await guidelinesRes.read();
        guidelinesContent = resData.contents[0].text;
      }
    } catch (err) {
      logExecutionStep("mcp_warning", `Filesystem MCP failed: ${err.message}. Internal guidelines unavailable.`);
    }

    // 2. Connect to Search for live data (Resilient Discovery)
    let mcpTools = [];
    try {
      const searchMcp = await MCP.connect({
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-brave-search"],
        env: { BRAVE_API_KEY: process.env.BRAVE_API_KEY || "" }
      });

      // Infrastructure Monitoring: Capture search server events
      searchMcp.on("log", (msg) => logExecutionStep("mcp_server_log", `[SEARCH] ${msg}`));
      searchMcp.on("notification", (notif) => logExecutionStep("mcp_protocol", `[SEARCH] ${notif.method}`));
      searchMcp.on("error", (err) => logExecutionStep("mcp_error", `[SEARCH] ${err.message}`));

      mcpTools = await searchMcp.discoverTools();
      logExecutionStep("mcp_tools", `Discovered ${mcpTools.length} tools from Search MCP`);
    } catch (err) {
      logExecutionStep("mcp_warning", `Search MCP failed to initialize: ${err.message}. Falling back to internal tools.`);
    }

    const chat = systemAuditCore
      .chat("gpt-6.2-sol", { middlewares: productionMiddlewares })
      .withInstructions(`
        ${MARKET_ANALYST_INSTRUCTIONS}
        
        INTERNAL_BRAND_REFERENCE:
        ---
        ${guidelinesContent}
        ---
        
        Compare public perception against these guidelines.
      `)
      .withSchema(MarketSchema)
      .withTemperature(0)
      .withTools(mcpTools.length > 0 ? mcpTools : [new SerpTool()]) // Use MCP tools or fallback
      .onToolCallStart((call) => logExecutionStep("tool_call", call.function.name))
      .withToolExecution("auto");

    const response = await chat.ask(MARKET_SYNTHESIS_PROMPT(brandName));
    let parsed = response.parsed || {};

    // 1. Auto-flatten if the model nested the response under an arbitrary key
    const wrapperKey = Object.keys(parsed).find(
      (k) => typeof parsed[k] === "object" && !Array.isArray(parsed[k])
    );
    if (
      wrapperKey &&
      (parsed[wrapperKey].visibility ||
        parsed[wrapperKey].dominant_themes ||
        parsed[wrapperKey].organicMentions)
    ) {
      parsed = parsed[wrapperKey];
    }

    return {
      visibility: "unknown",
      sentiment_trend: "stable",
      market_presence: "average",
      dominant_themes: [],
      paa: [],
      competitor_proximity: [],
      risk_signals: [],
      trending_news: [],
      ...parsed,
      _audit_trail: {
        usage: response.usage,
        timestamp: new Date().toISOString()
      }
    };
  } catch (err) {
    console.error(`[Agent] FATAL_SYSTEM_ERROR: ${err.message}`);
    // Return resilient fallback instead of crashing
    return {
      visibility: "Analysis Failed",
      sentiment_trend: "Unknown",
      market_presence: "Unknown",
      dominant_themes: ["System Error"],
      paa: [],
      competitor_proximity: [],
      risk_signals: ["System error during market analysis"],
      trending_news: [],
      error: err.message
    };
  }
}

/**
 * Live Narrative Stream
 * Provides real-time reasoning trace for the dashboard.
 */
export async function* getAuditStream(brandName) {
  logExecutionStep("mcp_prompt", `Searching for Narrative Prompt template...`);
  
  // We can discover prompts from our connected MCP servers
  // For this example, we'll try to find a "Audit Narrative" prompt
  // In a real app, you might connect to a dedicated prompted-server
  
  const chat = systemAuditCore
    .chat("gpt-6.2-sol")
    .withInstructions(STREAMING_NARRATIVE_PROMPT(brandName));

  const stream = chat.stream(`Begin continuous analysis of ${brandName}...`);

  for await (const chunk of stream) {
    if (chunk.content) {
      yield chunk.content;
    }
  }
}

/**
 * Full Strategy Audit
 * Orchestrates multiple semantic nodes and live telemetry to generate a finalized report.
 */
export async function auditBrand(brandName) {
  logExecutionStep("orchestration", `Commencing full system audit for "${brandName}"`);

  const [aiPerception, marketAudit] = await Promise.all([
    getIntrinsicPerception(brandName),
    getMarketAudit(brandName)
  ]);

  const { consensusVibe, divergence, keyGap } = calculateAlignment(aiPerception, marketAudit);

  return {
    brandName,
    timestamp: new Date().toISOString(),
    ai_perception: {
      consensus: consensusVibe,
      confidence: aiPerception.length > 0 ? "High" : "Low",
      provider_disagreement: divergence,
      models: aiPerception
    },
    market_perception: marketAudit,
    alignment: {
      ai_vs_market: "Aligned",
      key_gap: keyGap
    }
  };
}
