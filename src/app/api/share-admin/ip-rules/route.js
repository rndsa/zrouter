import { NextResponse } from "next/server";
import {
  listShareIpRules,
  addShareIpRule,
  deleteShareIpRule,
  isValidIp,
  normalizeIp,
} from "@/lib/localDb";

export const dynamic = "force-dynamic";

// IP control for API sharing (Fase 4): ban list + allowlist, managed from
// the "API Berbagi" tab. Dashboard-auth only.

// GET /api/share-admin/ip-rules
export async function GET() {
  try {
    const rules = await listShareIpRules();
    return NextResponse.json({ rules });
  } catch (error) {
    console.log("Error listing share IP rules:", error);
    return NextResponse.json({ error: "Failed to load IP rules" }, { status: 500 });
  }
}

// POST /api/share-admin/ip-rules  Body: { ip, kind: "ban" | "allow", note? }
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const kind = body.kind === "allow" ? "allow" : body.kind === "ban" ? "ban" : null;
    if (!kind) {
      return NextResponse.json({ error: "Kind must be 'ban' or 'allow'" }, { status: 400 });
    }
    if (!isValidIp(body.ip)) {
      return NextResponse.json({ error: "Invalid IP address" }, { status: 400 });
    }
    const ip = normalizeIp(body.ip);
    const existing = await listShareIpRules();
    if (existing.some((r) => r.ip === ip && r.kind === kind)) {
      return NextResponse.json({ error: "This IP is already in the list" }, { status: 409 });
    }
    const rule = await addShareIpRule({ ip, kind, note: body.note || "" });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    console.log("Error adding share IP rule:", error);
    return NextResponse.json({ error: "Failed to add the IP rule" }, { status: 500 });
  }
}

// DELETE /api/share-admin/ip-rules?id=<ruleId>
export async function DELETE(request) {
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
    const removed = await deleteShareIpRule(id);
    if (!removed) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    return NextResponse.json({ message: "IP rule deleted" });
  } catch (error) {
    console.log("Error deleting share IP rule:", error);
    return NextResponse.json({ error: "Failed to delete the IP rule" }, { status: 500 });
  }
}
