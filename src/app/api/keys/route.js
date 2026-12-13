import { NextResponse } from "next/server";
import { getApiKeys, createApiKey } from "@/lib/localDb";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { validateKeyPolicyInput } from "@/shared/utils/keyPolicy.js";

export const dynamic = "force-dynamic";

// GET /api/keys - List API keys
export async function GET() {
  try {
    const keys = await getApiKeys();
    return NextResponse.json({ keys });
  } catch (error) {
    console.log("Error fetching keys:", error);
    return NextResponse.json({ error: "Failed to fetch keys" }, { status: 500 });
  }
}

// POST /api/keys - Create new API key
// Body: { name, keyMode?: "personal" | "share", maxChildren?: number }
// keyMode "share" creates a share template: not itself usable for requests,
// recipients get their own child keys through its share link.
export async function POST(request) {
  try {
    const body = await request.json();
    const { name, keyMode, maxChildren, isPrivate } = body;

    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (keyMode !== undefined && keyMode !== "personal" && keyMode !== "share") {
      return NextResponse.json({ error: "keyMode must be \"personal\" or \"share\"" }, { status: 400 });
    }
    if (maxChildren !== undefined && maxChildren !== null) {
      if (!Number.isInteger(maxChildren) || maxChildren < 1 || maxChildren > 10000) {
        return NextResponse.json({ error: "maxChildren must be an integer between 1 and 10000" }, { status: 400 });
      }
    }

    const policy = validateKeyPolicyInput(body);
    if (!policy.ok) return NextResponse.json({ error: policy.error }, { status: 400 });

    // Always get machineId from server
    const machineId = await getConsistentMachineId();
    const apiKey = await createApiKey(name, machineId, {
      keyMode: keyMode || "personal",
      maxChildren: maxChildren ?? null,
      limits: policy.value.limits,
      inject: policy.value.inject,
      // Fase 5: a key can be born private (never shareable). Only
      // meaningful for personal keys — a share template is shareable by
      // definition, so the flag is ignored there.
      isPrivate: isPrivate === true && keyMode !== "share",
    });

    return NextResponse.json({
      key: apiKey.key,
      name: apiKey.name,
      id: apiKey.id,
      machineId: apiKey.machineId,
      keyMode: apiKey.keyMode,
      maxChildren: apiKey.maxChildren ?? null,
      isPrivate: apiKey.isPrivate,
    }, { status: 201 });
  } catch (error) {
    console.log("Error creating key:", error);
    return NextResponse.json({ error: "Failed to create key" }, { status: 500 });
  }
}
