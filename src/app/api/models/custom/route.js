import { NextResponse } from "next/server";
import { getCustomModels, addCustomModel, deleteCustomModel } from "@/models";
import { CAPACITY_META, isSttTransport } from "@/shared/constants/models";
import { isNonChatModel } from "open-sse/config/providerModels.js";

export const dynamic = "force-dynamic";

// Whitelist capability keys — booleans, plus an explicit contextWindow.
// contextWindow: null means "provider does not publish a window; do not
// infer one from the model name". A positive integer is the provider's
// published window and wins over generic capability patterns.
function sanitizeCaps(caps) {
  if (!caps || typeof caps !== "object") return null;
  const clean = {};
  for (const key of Object.keys(CAPACITY_META)) {
    if (typeof caps[key] === "boolean") clean[key] = caps[key];
  }
  if (Object.prototype.hasOwnProperty.call(caps, "contextWindow")) {
    if (caps.contextWindow === null) {
      clean.contextWindow = null;
    } else if (
      Number.isInteger(caps.contextWindow) &&
      caps.contextWindow > 0 &&
      caps.contextWindow <= 10_000_000
    ) {
      clean.contextWindow = caps.contextWindow;
    }
  }
  return Object.keys(clean).length ? clean : null;
}

// Accepted STT transport markers live in the shared whitelist
// (src/shared/constants/models STT_TRANSPORT_META) — the dashboard transport
// select and this validator must agree on one set, so neither owns a copy.
// Unknown or mistyped values are silently dropped, the same policy
// sanitizeCaps applies to capability keys.
function sanitizeTransport(transport, type) {
  if (type !== "stt" || !isSttTransport(transport)) return null;
  return transport.trim();
}

function sanitizeUpstreamModelId(upstreamModelId) {
  if (typeof upstreamModelId !== "string") return null;
  const trimmed = upstreamModelId.trim();
  if (!trimmed || trimmed.length > 256 || /[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}

// GET /api/models/custom - List all custom models
// Registry-declared non-chat models (e.g. SubQ Snap decision models) are
// hidden from model lists: they cannot serve chat completions. Their
// rows stay in the DB (POST/DELETE below still operate on them).
export async function GET() {
  try {
    const models = (await getCustomModels()).filter((m) => !isNonChatModel(m?.providerAlias, m?.id));
    return NextResponse.json({ models });
  } catch (error) {
    console.log("Error fetching custom models:", error);
    return NextResponse.json({ error: "Failed to fetch custom models" }, { status: 500 });
  }
}

// POST /api/models/custom - Add custom model
export async function POST(request) {
  try {
    const { providerAlias, id, type, name, caps, transport, upstreamModelId } = await request.json();
    if (!providerAlias || !id) {
      return NextResponse.json({ error: "providerAlias and id required" }, { status: 400 });
    }
    const cleanCaps = sanitizeCaps(caps);
    const cleanTransport = sanitizeTransport(transport, type || "llm");
    const cleanUpstreamModelId = sanitizeUpstreamModelId(upstreamModelId);
    const added = await addCustomModel({
      providerAlias,
      id,
      type: type || "llm",
      name,
      ...(cleanCaps ? { caps: cleanCaps } : {}),
      ...(cleanTransport ? { transport: cleanTransport } : {}),
      ...(cleanUpstreamModelId ? { upstreamModelId: cleanUpstreamModelId } : {}),
    });
    return NextResponse.json({ success: true, added });
  } catch (error) {
    console.log("Error adding custom model:", error);
    return NextResponse.json({ error: "Failed to add custom model" }, { status: 500 });
  }
}

// DELETE /api/models/custom?providerAlias=xxx&id=yyy&type=zzz
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const providerAlias = searchParams.get("providerAlias");
    const id = searchParams.get("id");
    const type = searchParams.get("type") || "llm";
    if (!providerAlias || !id) {
      return NextResponse.json({ error: "providerAlias and id required" }, { status: 400 });
    }
    await deleteCustomModel({ providerAlias, id, type });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.log("Error deleting custom model:", error);
    return NextResponse.json({ error: "Failed to delete custom model" }, { status: 500 });
  }
}
