import { NextResponse } from "next/server";
import { getSharePageData } from "@/lib/share/shareService.js";
import { getShareOrigin } from "@/lib/publicOrigin.js";
import { getSettings } from "@/lib/localDb";
import { shareRefusalResponse, sharePublicJson } from "@/lib/share/shareResponses.js";

export const dynamic = "force-dynamic";

// Public share endpoints: reachable without dashboard login (allow-listed in
// dashboardGuard). They serve ONLY by unguessable share token and never
// expose provider credentials.

// GET /api/share/[token] - everything the public share page renders
export async function GET(request, { params }) {
  try {
    const { token } = await params;
    // Fase 8: recipients always see the dedicated share origin when set.
    const settings = await getSettings().catch(() => null);
    const origin = getShareOrigin(request, settings);
    const result = await getSharePageData(token, origin);
    if (!result.ok) return shareRefusalResponse(result.code);
    return sharePublicJson(result.data);
  } catch (error) {
    console.log("Error loading share page data:", error);
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 500 });
  }
}
