import { NextResponse } from "next/server";
import {
  getApiKeyById,
  getActiveShareLinkForKey,
  revokeShareLinksForKey,
} from "@/lib/localDb";
import { createOrGetShareLink, shareUrl } from "@/lib/share/shareService.js";
import { updateShareLinkExpiry, updateShareLinkNote } from "@/lib/localDb";
import { getShareOrigin } from "@/lib/publicOrigin.js";
import { getSettings } from "@/lib/localDb";

export const dynamic = "force-dynamic";

async function shareOrigin(request) {
  const settings = await getSettings().catch(() => null);
  return getShareOrigin(request, settings);
}

async function linkPayload(request, link) {
  if (!link) return null;
  // Fase 8: generated share links always carry the dedicated share
  // origin when the owner configured one.
  const origin = await shareOrigin(request);
  return {
    id: link.id,
    url: shareUrl(origin, link.token),
    kind: link.kind,
    expiresAt: link.expiresAt,
    createdAt: link.createdAt,
    lastViewedAt: link.lastViewedAt,
    note: link.note || null,
  };
}

// Fase 6: owner note — plain text, short. Empty clears it.
function cleanNote(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined; // invalid
  const trimmed = value.trim().slice(0, 500);
  return trimmed === "" ? null : trimmed;
}

// GET /api/keys/[id]/share - the key's current share link (no rotation)
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    if (key.parentKeyId) {
      return NextResponse.json({ error: "Recipient keys cannot be shared again" }, { status: 400 });
    }
    // Fase 5: a private key reports no link, even if an old row survives.
    if (key.isPrivate) {
      return NextResponse.json({
        keyMode: key.keyMode,
        maxChildren: key.maxChildren ?? null,
        isPrivate: true,
        link: null,
      });
    }
    const link = await getActiveShareLinkForKey(id);
    return NextResponse.json({
      keyMode: key.keyMode,
      maxChildren: key.maxChildren ?? null,
      isPrivate: false,
      link: await linkPayload(request, link),
    });
  } catch (error) {
    console.log("Error fetching share link:", error);
    return NextResponse.json({ error: "Failed to load the share link" }, { status: 500 });
  }
}

// POST /api/keys/[id]/share - create the link, or regenerate it
// Body: { expiresAt?: string | null, regenerate?: boolean, note?: string | null }
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    if (key.parentKeyId) {
      return NextResponse.json({ error: "Recipient keys cannot be shared again" }, { status: 400 });
    }
    if (key.isPrivate) {
      return NextResponse.json({ error: "Private keys cannot be shared" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    let expiresAt = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null) {
      const t = Date.parse(body.expiresAt);
      if (!Number.isFinite(t)) {
        return NextResponse.json({ error: "expiresAt must be a valid date" }, { status: 400 });
      }
      if (t <= Date.now()) {
        return NextResponse.json({ error: "expiresAt must be in the future" }, { status: 400 });
      }
      expiresAt = new Date(t).toISOString();
    }

    let note;
    if ("note" in body) {
      note = cleanNote(body.note);
      if (note === undefined) {
        return NextResponse.json({ error: "Note must be text" }, { status: 400 });
      }
    }

    const link = await createOrGetShareLink(key, {
      expiresAt,
      regenerate: body.regenerate === true,
      note,
    });
    return NextResponse.json({ link: await linkPayload(request, link) }, { status: 201 });
  } catch (error) {
    console.log("Error creating share link:", error);
    return NextResponse.json({ error: "Failed to create the share link" }, { status: 500 });
  }
}

// PATCH /api/keys/[id]/share - edit the active link's settings in place
// (Fase 4, from the API Berbagi tab). Body: { expiresAt?: string | null,
// note?: string | null } — null clears the field. The token itself does
// not change.
export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    if (key.isPrivate) {
      return NextResponse.json({ error: "Private keys cannot be shared" }, { status: 403 });
    }
    const link = await getActiveShareLinkForKey(id);
    if (!link) return NextResponse.json({ error: "This key does not have an active link yet" }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    if (!("expiresAt" in body) && !("note" in body)) {
      return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
    }
    if ("expiresAt" in body) {
      let expiresAt = null;
      if (body.expiresAt !== null) {
        const t = Date.parse(body.expiresAt);
        if (!Number.isFinite(t)) {
          return NextResponse.json({ error: "expiresAt must be a valid date" }, { status: 400 });
        }
        if (t <= Date.now()) {
          return NextResponse.json({ error: "expiresAt must be in the future" }, { status: 400 });
        }
        expiresAt = new Date(t).toISOString();
      }
      await updateShareLinkExpiry(link.id, expiresAt);
    }
    if ("note" in body) {
      const note = cleanNote(body.note);
      if (note === undefined) {
        return NextResponse.json({ error: "Note must be text" }, { status: 400 });
      }
      await updateShareLinkNote(link.id, note);
    }
    const updated = await getActiveShareLinkForKey(id);
    return NextResponse.json({ link: await linkPayload(request, updated) });
  } catch (error) {
    console.log("Error updating share link:", error);
    return NextResponse.json({ error: "Failed to update the share link" }, { status: 500 });
  }
}

// DELETE /api/keys/[id]/share - revoke the key's share link
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    await revokeShareLinksForKey(id);
    return NextResponse.json({ message: "Share link revoked" });
  } catch (error) {
    console.log("Error revoking share link:", error);
    return NextResponse.json({ error: "Failed to revoke the share link" }, { status: 500 });
  }
}
