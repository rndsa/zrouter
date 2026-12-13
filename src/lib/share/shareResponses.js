import { NextResponse } from "next/server";

// Shared response helpers for the public /api/share/* routes: honest,
// plain-language refusal messages (one per situation, not one generic
// error) and hardened headers for anything served by bearer link.

export const SHARE_REFUSALS = {
  not_found: { status: 404, message: "Link not found. Check the address again, or ask the key owner for a new link." },
  expired: { status: 410, message: "This link has expired. Ask the key owner for a new link." },
  revoked: { status: 410, message: "This link has been revoked by the key owner." },
  disabled: { status: 403, message: "This key is paused by its owner. Try again later." },
  private: { status: 403, message: "This key is private and is not shared by its owner." },
  not_enroll: { status: 400, message: "This is not a recipient enrollment link." },
  name_required: { status: 400, message: "Enter your name first to claim a key." },
  slot_full: { status: 429, message: "The recipient quota for this link is full. Contact the key owner." },
  ip_banned: { status: 403, message: "This IP address is blocked by the key owner, so it cannot claim a key. Contact the key owner if this is a mistake." },
  ip_not_allowed: { status: 403, message: "Claiming a key from this link is restricted to certain addresses only. Contact the key owner to be added to the allowed list." },
};

const PUBLIC_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export function shareRefusalResponse(code) {
  const r = SHARE_REFUSALS[code] || SHARE_REFUSALS.not_found;
  return NextResponse.json({ error: r.message, code }, { status: r.status, headers: PUBLIC_HEADERS });
}

export function sharePublicJson(data, status = 200) {
  return NextResponse.json(data, { status, headers: PUBLIC_HEADERS });
}
