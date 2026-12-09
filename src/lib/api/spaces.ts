/**
 * Spaces a campaign can run in (members-only).
 *
 * - listCampaignSpaces → GET /api/v1/agents/spaces
 * - createSpace        → POST /api/v1/agents/spaces (plain, seed:false)
 * - listSquads         → GET /api/v1/agents/squads
 * - hireSquad          → POST /api/v1/agents/squads/hire
 *
 * Every campaign create tool takes the returned `id` as `space_id` to run
 * members-only in that space (Stars, never the ProductClank network).
 */
import { request } from "./client.js";

export interface CampaignSpace {
  id: string;
  name: string;
  description: string | null;
  /** owner = the user's own space; delegate = run on someone else's behalf. */
  role: "owner" | "delegate";
  /** Members who can take work (the owner excluded). 0 = cannot run a campaign yet. */
  member_count: number;
  can_run_campaigns: boolean;
}

export interface ListCampaignSpacesResult {
  success: boolean;
  spaces: CampaignSpace[];
  next_step?: string;
}

export function listCampaignSpaces(callerUserId: string): Promise<ListCampaignSpacesResult> {
  return request(callerUserId, "/agents/spaces", { method: "GET" });
}

// ── Create a space (a community squad) ──────────────────────────────────────

export interface CreateSpaceResult {
  success: boolean;
  space_id: string;
  invite_code: string;
  /** The join link the owner shares with their community. */
  invite_url: string;
  member_count: number;
  seeded: boolean;
  space_url: string;
  onboarding_bonus: { granted: boolean; already_granted: boolean; new_balance: number | null } | null;
  next_step?: { description: string; space_id: string; invite_url: string };
}

/** POST /api/v1/agents/spaces — a plain (unseeded) space owned by the acting user. Free. */
export function createSpace(params: {
  callerUserId: string;
  name: string;
  description?: string;
}): Promise<CreateSpaceResult> {
  return request(params.callerUserId, "/agents/spaces", {
    method: "POST",
    // seed:false pins the plain path: seeding is a partner integration, never the connector.
    body: JSON.stringify({ name: params.name, description: params.description, seed: false }),
  });
}

// ── Squads a brand can hire ─────────────────────────────────────────────────

export interface SquadPlay {
  goal: string;
  tool: string;
  endpoint: string;
}

export interface SquadListing {
  squad_id: string;
  kind: "productclank_network" | "house" | "community" | "agency";
  name: string;
  description: string | null;
  self_serve: boolean;
  needs_approval: boolean;
  [key: string]: unknown;
}

export interface ListSquadsResult {
  success: boolean;
  squads: SquadListing[];
  brokered_hire_terms: Record<string, unknown>;
  next_step?: string;
}

/** GET /api/v1/agents/squads — ProductClank network first (self-serve), then brokered squads. Free. */
export function listSquads(callerUserId: string): Promise<ListSquadsResult> {
  return request(callerUserId, "/agents/squads", { method: "GET" });
}

export interface HireSquadResult {
  success: boolean;
  squad_id: string;
  squad_name?: string;
  self_serve: boolean;
  status: "ready" | "pending_approval";
  request_id?: string;
  quote?: { squad_fee_usd: number | null; budget_usd: number; platform_fee_usd: number; total_usd: number };
  plays?: SquadPlay[];
  message?: string;
  next_step?: string;
}

/** POST /api/v1/agents/squads/hire — self-serve plays for "productclank"; a brokered request otherwise. Free. */
export function hireSquad(params: {
  callerUserId: string;
  squadId?: string;
  brief?: string;
  budgetUsd?: number;
  squadSize?: string;
  customCreators?: number;
  email?: string;
  contactName?: string;
  companyName?: string;
  productUrl?: string;
  timeline?: string;
}): Promise<HireSquadResult> {
  return request(params.callerUserId, "/agents/squads/hire", {
    method: "POST",
    body: JSON.stringify({
      squad_id: params.squadId,
      brief: params.brief,
      budget_usd: params.budgetUsd,
      squad_size: params.squadSize,
      custom_creators: params.customCreators,
      email: params.email,
      contact_name: params.contactName,
      company_name: params.companyName,
      product_url: params.productUrl,
      timeline: params.timeline,
    }),
  });
}
