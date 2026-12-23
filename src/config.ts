import { readFileSync } from "node:fs";

/**
 * Environment configuration for the ProductClank MCP server.
 *
 * Runtime-critical secrets (Supabase, provision secret, grant secret) are validated
 * lazily via assertRuntimeConfig() at server startup, so tooling (tsc, lint) can
 * import this module without a fully-populated environment.
 */

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

/**
 * Server version — reported over MCP (`initialize`), on /health, and as a
 * property on every analytics event.
 *
 * Read from package.json rather than duplicated here. It used to be a literal
 * with a "keep in sync" comment, and it did not stay in sync: 0.9.6 deployed
 * correctly while /health still said 0.9.5, which is indistinguishable from a
 * deploy that silently did not land. The version is how a deploy is verified,
 * so it cannot be a second copy someone has to remember.
 *
 * `../package.json` resolves from this module's location in both layouts:
 * `dist/config.js` -> /app/package.json in the container, and `src/config.ts`
 * -> the repo root under tsx. If it cannot be read we report it as unknown —
 * a missing version is honest, a stale one is a trap.
 */
function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed: unknown = JSON.parse(raw);
    const version =
      parsed && typeof parsed === "object" && "version" in parsed
        ? (parsed as { version?: unknown }).version
        : undefined;
    return typeof version === "string" && version ? version : "0.0.0-unknown";
  } catch {
    return "0.0.0-unknown";
  }
}

export const SERVER_VERSION = readPackageVersion();

const issuer = optional(
  "OAUTH_ISSUER",
  optional("MCP_SERVER_URL", "http://localhost:3100")
);

export const config = {
  port: parseInt(process.env.PORT || "3100", 10),
  mcpServerUrl: optional("MCP_SERVER_URL", "http://localhost:3100"),
  webappUrl: optional("PRODUCTCLANK_WEBAPP_URL", "https://www.productclank.com"),
  productclankApiUrl: optional(
    "PRODUCTCLANK_API_URL",
    "https://api.productclank.com/api/v1"
  ),

  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  /**
   * Auth for the webapp's POST /agents/connector/provision route — the ONLY
   * standing upstream secret this server holds. It can provision per-user
   * connector agents; it is NOT an agent key and cannot act as one. Replaced
   * PRODUCTCLANK_TRUSTED_KEY in the per-user-agents migration (v0.8.0).
   */
  provisionSecret: process.env.MCP_PROVISION_SECRET ?? "",
  grantSecret: process.env.MCP_GRANT_SECRET ?? "",
  /** ProductClank User ids that see the owner-only tools. Unset = nobody does. */
  ownerUserIds: new Set((process.env.OWNER_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean)),

  oauth: {
    issuer,
    scopesSupported: ["boost:write", "products:read", "credits:read"] as const,
    accessTokenTtlSeconds: parseInt(
      optional("ACCESS_TOKEN_TTL_SECONDS", "3600"),
      10
    ),
    refreshTokenTtlSeconds: parseInt(
      optional("REFRESH_TOKEN_TTL_SECONDS", String(60 * 60 * 24 * 30)),
      10
    ),
    authCodeTtlSeconds: parseInt(optional("AUTH_CODE_TTL_SECONDS", "300"), 10),
    loginStateTtlSeconds: parseInt(
      optional("LOGIN_STATE_TTL_SECONDS", "900"),
      10
    ),
  },

  posthog: {
    // Adoption telemetry (see lib/analytics.ts). Unset = instrumentation off.
    // Use the same project key as the webapp so MCP activity and webapp
    // activity land on one person timeline.
    apiKey: process.env.POSTHOG_API_KEY ?? "",
    host: optional("POSTHOG_HOST", "https://us.i.posthog.com"),
  },

  session: {
    // Close an MCP transport that hasn't seen a request in this long. Discovery
    // clients (health checks, glama.ai) open a session via initialize and
    // usually never send a DELETE to close it, so without a sweep those
    // transports would accumulate in memory until the next restart.
    //
    // An hour, not ten minutes: this is a CHAT connector, and people routinely
    // leave a conversation for longer than that before asking the next thing.
    // A swept session makes the next call 404 "Session not found", which the
    // client has to notice and recover from. Sessions in flight are never
    // swept regardless (see index.ts), so the only cost of a longer TTL is a
    // handful of idle McpServer instances.
    idleTtlMs: parseInt(
      optional("MCP_SESSION_IDLE_TTL_MS", String(60 * 60 * 1000)),
      10
    ),
    sweepIntervalMs: parseInt(
      optional("MCP_SESSION_SWEEP_MS", String(60 * 1000)),
      10
    ),
  },
};

/**
 * Fail fast at startup if a required secret is missing.
 */
export function assertRuntimeConfig(): void {
  const missing: string[] = [];
  if (!config.supabaseUrl) missing.push("SUPABASE_URL");
  if (!config.supabaseServiceRoleKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!config.provisionSecret) missing.push("MCP_PROVISION_SECRET");
  if (!config.grantSecret) missing.push("MCP_GRANT_SECRET");
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. See .env.example.`
    );
  }
}
