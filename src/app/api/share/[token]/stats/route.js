import { NextResponse } from "next/server";
import { resolveShareLink, getShareFamilyStats } from "@/lib/share/shareService.js";
import { shareRefusalResponse, sharePublicJson } from "@/lib/share/shareResponses.js";

export const dynamic = "force-dynamic";

// GET /api/share/[token]/stats - combined usage of the whole share family
// (the key plus every recipient key issued from it).
export async function GET(request, { params }) {
  try {
    const { token } = await params;
    const resolved = await resolveShareLink(token);
    if (!resolved.ok) return shareRefusalResponse(resolved.code);
    const stats = await getShareFamilyStats(resolved.key.id);
    return sharePublicJson(stats || { requests: 0, tokens: 0, children: 0, activeChildren: 0 });
  } catch (error) {
    console.log("Error loading share stats:", error);
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 500 });
  }
}
