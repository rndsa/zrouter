import { NextResponse } from "next/server";
import { issueChildKey, getClientIp } from "@/lib/share/shareService.js";
import { shareRefusalResponse, sharePublicJson } from "@/lib/share/shareResponses.js";

export const dynamic = "force-dynamic";

// POST /api/share/[token]/issue - a visitor claims the shared pool key
// (Fase 27: same key for every recipient).
export async function POST(request, { params }) {
  try {
    const { token } = await params;
    const body = await request.json().catch(() => ({}));
    const result = await issueChildKey(token, { name: body.name }, getClientIp(request));
    if (!result.ok) return shareRefusalResponse(result.code);
    const issuedSecret = result.child.key;
    return sharePublicJson({
      apiKey: issuedSecret,
      keyName: result.child.name,
      message: "This is the shared pool key. Save it in a safe place.",
    }, 201);
  } catch (error) {
    console.log("Error issuing shared key:", error);
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 500 });
  }
}
