/**
 * Cloudflare Workers entry point for the Syncro MCP Server.
 *
 * Serves the full MCP server over the Streamable HTTP transport using the SDK's
 * Web Standard transport (Request/Response), which runs natively on Workers.
 * It reuses the exact same `createMcpServer()` factory as the stdio / Node HTTP
 * entrypoints (see `mcp-server.ts`), so there is no second tool implementation
 * to maintain.
 *
 * Every /mcp request except OPTIONS preflight requires X-Gateway-S2S signed
 * with CONDUIT_S2S_SECRET (at least 32 characters) in every auth mode.
 * For local development only, MCP_ALLOW_INSECURE_DEV=1 permits an empty
 * secret. Placeholders always fail.
 *
 * Health probes and OPTIONS preflight stay open. Only exact Origin matches
 * in CORS_ALLOWED_ORIGINS receive Access-Control-Allow-Origin.
 *
 * Syncro credentials are resolved per request according to AUTH_MODE:
 * 1. Gateway headers (when AUTH_MODE=gateway):
 *    - X-Syncro-API-Key
 *    - X-Syncro-Subdomain (optional)
 * 2. Worker secrets / vars (env mode):
 *    - SYNCRO_API_KEY
 *    - SYNCRO_SUBDOMAIN (optional)
 *
 * Per-request credentials are propagated through AsyncLocalStorage
 * (`credentialStore`), exactly as in the Node HTTP transport, so concurrent
 * requests stay isolated without mutating any shared global state. `nodejs_compat`
 * provides `async_hooks` on workerd.
 *
 * In env mode, `tools/list` and `initialize` work without Syncro credentials.
 * Gateway mode requires Syncro credentials on every signed MCP request.
 */

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer, resolveGatewayCredentials } from "./mcp-server.js";
import {
  credentialStore,
  type RequestCredentials,
} from "./utils/credential-store.js";
import { isKnownPlaceholderSecret, S2S_HEADER, verifyS2sHeader } from "./s2s-verify.js";
import { runWithServerRef } from "./utils/server-ref.js";
import { runWithClientScope } from "./utils/client.js";

export interface Env {
  SYNCRO_API_KEY?: string;
  SYNCRO_SUBDOMAIN?: string;
  AUTH_MODE?: string;
  CONDUIT_S2S_SECRET?: string;
  MCP_ALLOW_INSECURE_DEV?: string;
  CORS_ALLOWED_ORIGINS?: string;
  LOG_LEVEL?: string;
}

const MIN_S2S_SECRET_LENGTH = 32;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, X-Gateway-S2S, Mcp-Session-Id, MCP-Protocol-Version, X-Syncro-API-Key, X-Syncro-Subdomain",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function withCors(res: Response, request: Request, env: Env): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  headers.delete("Access-Control-Allow-Origin");
  if (
    env.CORS_ALLOWED_ORIGINS &&
    !headers.get("Vary")?.split(",").some((name) => name.trim().toLowerCase() === "origin")
  ) {
    headers.append("Vary", "Origin");
  }
  const origin = request.headers.get("Origin");
  if (
    origin &&
    origin !== "*" &&
    env.CORS_ALLOWED_ORIGINS?.split(",").some((entry) => entry.trim() === origin)
  ) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * Run the MCP request through a fresh server + Web Standard transport.
 * Stateless: a new server/transport pair is created per request. The server
 * is likewise bound to the per-request async context (not a module-level
 * global) so elicitation helpers resolve *this* request's server even
 * after await gaps, and never a concurrent request's — see
 * utils/server-ref.ts. The Syncro client cache is scoped the same way
 * (see utils/client.ts) so concurrent requests never share or invalidate
 * each other's client.
 */
async function handleMcp(request: Request): Promise<Response> {
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  return runWithServerRef(server, () =>
    runWithClientScope(async () => {
      await server.connect(transport);

      try {
        return await transport.handleRequest(request);
      } finally {
        await transport.close();
        await server.close();
      }
    })
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withCors(await handleRequest(request, env), request, env);
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  // CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // Keep liveness probes open.
  if (url.pathname === "/health" || url.pathname === "/healthz") {
    return json({
      status: "ok",
      transport: "http",
      authMode: env.AUTH_MODE === "gateway" ? "gateway" : "env",
      timestamp: new Date().toISOString(),
    });
  }

  if (url.pathname === "/mcp") {
    const secret = env.CONDUIT_S2S_SECRET?.trim() ?? "";
    if (
      (secret.length > 0 && secret.length < MIN_S2S_SECRET_LENGTH) ||
      isKnownPlaceholderSecret(secret) ||
      (!secret && env.MCP_ALLOW_INSECURE_DEV !== "1")
    ) {
      return json(
        { error: `CONDUIT_S2S_SECRET must be a non-placeholder secret of at least ${MIN_S2S_SECRET_LENGTH} characters.` },
        503
      );
    }
    if (secret && !verifyS2sHeader(request.headers.get(S2S_HEADER) ?? undefined, secret)) {
      return json(
        {
          error:
            "Missing or invalid X-Gateway-S2S header: this endpoint only accepts requests signed by the gateway.",
        },
        401
      );
    }

    const authMode = env.AUTH_MODE || "env";
    if (authMode !== "env" && authMode !== "gateway") {
      return json({ error: 'Invalid AUTH_MODE: expected "env" or "gateway".' }, 400);
    }

    let creds: RequestCredentials | undefined;
    if (authMode === "gateway") {
      const resolved = resolveGatewayCredentials(
        (name) => request.headers.get(name) ?? undefined
      );
      if (resolved.error) {
        return json(
          {
            error: "Missing credentials",
            message: "Gateway mode requires X-Syncro-API-Key header",
            required: ["X-Syncro-API-Key"],
            optional: ["X-Syncro-Subdomain"],
          },
          401
        );
      }
      creds = resolved.creds;
    } else if (env.SYNCRO_API_KEY) {
      // env mode: build credentials from Worker secrets if present.
      // (Absent creds are fine — tools/list still works, tools/call errors.)
      creds = {
        apiKey: env.SYNCRO_API_KEY,
        ...(env.SYNCRO_SUBDOMAIN ? { subdomain: env.SYNCRO_SUBDOMAIN } : {}),
      };
    }

    // Run inside the AsyncLocalStorage scope so the Syncro client picks up
    // per-request credentials (same mechanism as the Node HTTP transport).
    if (creds) {
      return credentialStore.run(creds, () => handleMcp(request));
    }
    return handleMcp(request);
  }

  return json({ error: "Not found", endpoints: ["/mcp", "/health"] }, 404);
}
