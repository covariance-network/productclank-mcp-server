/**
 * Squads tools — create a community squad, and hire one.
 *
 * - create_space (free): a plain space owned by the user. A community leader
 *   shares the invite link; members join and back each other's launches
 *   (campaigns run with this space_id are members-only, paid in Stars).
 * - find_squads (free): the squads a brand can hire. The ProductClank network
 *   comes first: it is self-serve (any campaign on the public network, per
 *   action in credits). House squads and approved community/agency squads are
 *   brokered.
 * - hire_squad (free): "productclank" returns the plays to start now and books
 *   nothing; any other squad sends a hire request the team approves by hand.
 *   A brokered request needs confirmed: true (it alerts the team and emails the
 *   user), so the first call without it only shows the summary.
 *
 * Full profile only: the self-serve plays include boost_post, which the
 * creator profile does not serve (see ./index.ts).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { getUserId, textResult, errorResult, toolError, NOT_AUTHED, type ToolExtra } from "./_shared.js";

const PRODUCTCLANK = "productclank";

export function registerSquadTools(server: McpServer): void {
  server.registerTool(
    "create_space",
    {
      title: "Create a space (a community squad)",
      description:
        "Create a space owned by the user: a private home for their community (a WhatsApp/Telegram/Discord group, a founders' circle, an accelerator cohort) where members back each other's launches. Free. Returns an invite_url to share with the community; members join with it (join_space). Then any campaign tool run with this space_id (boost_post, create_campaign with members_only, create_content_campaign, create_action_campaign) is MEMBERS-ONLY: only members see it and they earn Stars. A space with 0 members cannot run a campaign yet, so the next step is always to share the invite link. Use it when the user leads a community, or wants a group that supports each other's launches. Do NOT use it just to run one campaign on the public network — omit space_id for that. Confirm the space name with the user first; a user can own up to 20 active spaces.",
      inputSchema: {
        name: z.string().min(1).max(100).describe("The space name members see when they join, e.g. the community's name"),
        description: z
          .string()
          .max(500)
          .optional()
          .describe("One line on who the space is for, e.g. \"Founders in Lisbon who back each other's launches\""),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.createSpace({
          callerUserId: userId,
          name: args.name,
          description: args.description,
        });
        return textResult({
          space_id: result.space_id,
          invite_url: result.invite_url,
          invite_code: result.invite_code,
          space_url: result.space_url,
          member_count: result.member_count,
          onboarding_bonus: result.onboarding_bonus,
          next_step:
            "Give the user the invite_url to share in their community's group chat. Once members join, run campaigns with space_id (members only, they earn Stars). list_spaces shows the member count.",
          user_note: `Your space is ready. Share this link with your community so they can join: ${result.invite_url}`,
        });
      } catch (error) {
        return toolError(error, "Creating the space failed");
      }
    }
  );

  server.registerTool(
    "find_squads",
    {
      title: "Find a squad to hire",
      description:
        "The distribution squads a brand can hire. Free. The first is always the ProductClank network (squad_id \"productclank\"): SELF-SERVE, no approval, no squad fee — run any campaign on the public network and pay per action in credits; its `plays` name the tool for each goal. Then house squads run by ProductClank (by niche: AI tools, developer tools, crypto…) and approved community/agency squads, with their proven numbers (roster, delivered posts, measured views). Those are brokered: hire_squad sends a request the team approves (min budget and squad fee in brokered_hire_terms). Recommend the ProductClank network as the easy first try; suggest a house or community squad when the user wants a niche audience and has the budget.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (_args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const result = await api.listSquads(userId);
        return textResult({
          squads: result.squads,
          brokered_hire_terms: result.brokered_hire_terms,
          next_step: result.next_step,
        });
      } catch (error) {
        return toolError(error, "Listing squads failed");
      }
    }
  );

  server.registerTool(
    "hire_squad",
    {
      title: "Hire a squad",
      description:
        "Hire a distribution squad. Free to call. squad_id \"productclank\" (the default) is the ProductClank network: SELF-SERVE — it books nothing and returns the plays to start now (boost_post, create_campaign, create_content_campaign, create_action_campaign), run WITHOUT space_id and billed per action; call check_balance for prices and state the cost before the paid call. Any other squad_id from find_squads is BROKERED: it sends a hire request to the ProductClank team, who review it and reply by email; nothing is charged until the brief is agreed. A brokered request needs brief, budget_usd (minimum $1,000; 100% goes to the squad as its reward pool) and squad_size (small = 5 creators, medium = 10, large = 20, custom = 21+ with custom_creators), and confirmed: true. Call it first WITHOUT confirmed to get the summary, show it to the user, and send it only after they say yes.",
      inputSchema: {
        squad_id: z
          .string()
          .optional()
          .describe("\"productclank\" (default, self-serve), or a squad_id from find_squads (\"house-<niche>\" or a community squad id)"),
        brief: z.string().max(2000).optional().describe("Brokered: what to promote and what the squad should do"),
        budget_usd: z.number().int().min(1000).optional().describe("Brokered: the reward pool in USD, min 1000; 100% goes to the squad"),
        squad_size: z.enum(["small", "medium", "large", "custom"]).optional().describe("Brokered: small 5, medium 10, large 20 creators, or custom (21+)"),
        custom_creators: z.number().int().min(21).max(1000).optional().describe("Brokered, squad_size custom only: how many creators"),
        product_url: z.string().optional().describe("Brokered: the product's website"),
        timeline: z.string().max(200).optional().describe("Brokered: launch date or timing, e.g. \"launch on Dec 10\""),
        company_name: z.string().max(200).optional().describe("The brand or company hiring the squad"),
        contact_name: z.string().max(200).optional().describe("Who the team should reply to"),
        email: z.string().optional().describe("Brokered: where the team replies. Default: the account email"),
        confirmed: z
          .boolean()
          .optional()
          .describe("Brokered only: true sends the request (it alerts the team). Omit first to show the user the summary."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      const squadId = (args.squad_id ?? "").trim() || PRODUCTCLANK;
      const brokered = squadId.toLowerCase() !== PRODUCTCLANK;

      if (brokered && args.confirmed !== true) {
        const missing = [
          !args.brief ? "brief" : null,
          !args.budget_usd ? "budget_usd" : null,
          !args.squad_size ? "squad_size" : null,
        ].filter(Boolean);
        return textResult({
          status: "needs_confirmation",
          squad_id: squadId,
          summary: {
            brief: args.brief ?? null,
            budget_usd: args.budget_usd ?? null,
            squad_size: args.squad_size ?? null,
            custom_creators: args.custom_creators ?? null,
            product_url: args.product_url ?? null,
            timeline: args.timeline ?? null,
            reply_to: args.email ?? "the account email",
          },
          missing,
          next_step:
            missing.length > 0
              ? `Ask the user for: ${missing.join(", ")}. Then show the summary and call again with confirmed: true.`
              : "Show the user this summary (and the squad fee for the size from find_squads' brokered_hire_terms). If they say yes, call hire_squad again with the same fields and confirmed: true.",
          user_note:
            "This sends a hire request to the ProductClank team. They review it and reply by email. Nothing is charged until you agree to the brief.",
        });
      }

      try {
        const result = await api.hireSquad({
          callerUserId: userId,
          squadId,
          brief: args.brief,
          budgetUsd: args.budget_usd,
          squadSize: args.squad_size,
          customCreators: args.custom_creators,
          email: args.email,
          contactName: args.contact_name,
          companyName: args.company_name,
          productUrl: args.product_url,
          timeline: args.timeline,
        });
        if (result.self_serve) {
          return textResult({
            squad_id: result.squad_id,
            status: result.status,
            plays: result.plays,
            next_step: result.next_step,
            user_note:
              "The ProductClank network is self-serve: no approval needed. Pick what you want done and it starts now, priced per action.",
          });
        }
        return textResult({
          squad_id: result.squad_id,
          squad_name: result.squad_name,
          status: result.status,
          request_id: result.request_id,
          quote: result.quote,
          next_step: result.next_step,
          user_note: result.message,
        });
      } catch (error) {
        return toolError(error, "Hiring the squad failed");
      }
    }
  );
}
