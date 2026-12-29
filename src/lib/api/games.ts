/** Squad games: where the acting user stands, and joining one. Free. */
import { request } from "./client.js";

/** Only the fields the tools read; the rest is relayed as it comes. */
export interface GameStatus {
  game: string;
  name: string;
  joined: boolean;
  [field: string]: unknown;
}

export function getGames(params: { callerUserId: string; game?: string }): Promise<{ success: boolean; games: GameStatus[]; total: number; message?: string }> {
  const query = params.game ? `?game=${encodeURIComponent(params.game)}` : "";
  return request(params.callerUserId, `/agents/games${query}`, { method: "GET" });
}

export function joinGame(params: { callerUserId: string; game?: string; inviteCode?: string; communityId?: string; ref?: string }): Promise<{ success: boolean; already_joined: boolean; status: GameStatus }> {
  return request(params.callerUserId, "/agents/games/join", {
    method: "POST",
    body: JSON.stringify({ game: params.game, invite_code: params.inviteCode, community_id: params.communityId, ref: params.ref }),
  });
}
