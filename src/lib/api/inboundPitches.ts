/**
 * Inbound pitches — the ProductClank owner's own inbox work. Wraps
 * /owner/inbound-pitches, which only answers an admin's own connector key.
 * Not part of the public Agents API.
 */

import { request } from "./client.js";

export type PitchDecision = "approve" | "withdraw" | "redraft" | "dismiss";

export interface PitchDecisionInput {
  decision: PitchDecision;
  to?: string;
  subject?: string;
  body?: string;
  offer?: string;
  never_again?: boolean;
}

export function listInboundPitches(callerUserId: string): Promise<Record<string, unknown>> {
  return request(callerUserId, "/owner/inbound-pitches", { method: "GET" });
}

export function decideInboundPitch(
  callerUserId: string,
  pitchId: string,
  input: PitchDecisionInput
): Promise<Record<string, unknown>> {
  return request(callerUserId, `/owner/inbound-pitches/${encodeURIComponent(pitchId)}`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}
