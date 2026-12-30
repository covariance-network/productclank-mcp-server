/**
 * Squad games: a community races to help its members' posts. get_game_status and
 * join_game cover what the generic participation tools can't: the board, and the
 * join that also saves which community the user plays for. Doing a task is the
 * normal hold_opportunity → submit_participation.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as api from "../lib/api/index.js";
import { getUserId, textResult, errorResult, toolError, NOT_AUTHED, type ToolExtra } from "./_shared.js";

export function registerGameTools(server: McpServer): void {
  server.registerTool(
    "get_game_status",
    {
      title: "See my squad game",
      description:
        "The user's squad games (The Squad Games and other community games): rank, points, time left and open tasks. Free, read-only. Use it for \"how am I doing in the game?\" or a daily check for new tasks. To do a task: the user picks one → hold_opportunity with its reply_id (returns the draft) → they edit and post it from their own account → submit_participation with their link. Only reply and quote tasks can be done here. For everything under on_the_web, send them to play_url. joined: false means they are not in the game: offer join_game.",
      inputSchema: {
        game: z.string().optional().describe("The game's short name from its link (productclank.com/games/<game>). Leave out to get all the user's running games."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ game }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const { games, total, message } = await api.getGames({ callerUserId: userId, game });
        return textResult({ games, total, ...(message ? { message } : {}) });
      } catch (error) {
        return toolError(error, "Failed to load the game");
      }
    }
  );

  server.registerTool(
    "join_game",
    {
      title: "Join a squad game",
      description:
        "Join a squad game as the user, only after they say yes. Free. People play for a community, so they must be in one that plays: pass invite_code (their community's code) to join the community and the game in one step. Error pick_community or pick_game returns a list: ask the user, never choose for them, because the community can't be changed later. Then call again with community_id or game. Already in: returns already_joined. The result has their status and first tasks. For a community without a game, use join_space.",
      inputSchema: {
        game: z.string().optional().describe("The game's short name from its link (productclank.com/games/<game>). Leave out when the user's community plays only one."),
        invite_code: z.string().optional().describe("Invite code of the user's community, if they are not a member yet"),
        community_id: z.string().optional().describe("The community the user chose to play for, from a pick_community error"),
        ref: z.string().optional().describe("The `ref` value from a friend's game link, so the friend gets credit"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ game, invite_code, community_id, ref }, extra) => {
      const userId = getUserId(extra as ToolExtra);
      if (!userId) return errorResult(NOT_AUTHED);
      try {
        const { already_joined, status } = await api.joinGame({ callerUserId: userId, game, inviteCode: invite_code, communityId: community_id, ref });
        return textResult({ already_joined, status });
      } catch (error) {
        // The refusal carries the list to choose from; the plain message would drop it.
        const body = error instanceof api.ApiError ? (error.body as { error?: unknown; games?: unknown; communities?: unknown } | null) : null;
        if (body && (body.games || body.communities)) {
          return errorResult(JSON.stringify({ error: body.error, message: (error as Error).message, games: body.games, communities: body.communities }));
        }
        return toolError(error, "Failed to join the game");
      }
    }
  );
}
