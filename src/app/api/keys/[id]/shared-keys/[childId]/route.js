import { NextResponse } from "next/server";
import { getApiKeyById, updateApiKey } from "@/lib/localDb";

export const dynamic = "force-dynamic";

// DELETE /api/keys/[id]/shared-keys/[childId] - revoke one recipient key
export async function DELETE(request, { params }) {
  try {
    const { id, childId } = await params;
    const parent = await getApiKeyById(id);
    if (!parent) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    const child = await getApiKeyById(childId);
    if (!child || child.parentKeyId !== id) {
      return NextResponse.json({ error: "Recipient key not found" }, { status: 404 });
    }
    await updateApiKey(childId, { isActive: false });
    return NextResponse.json({ message: "Recipient key revoked" });
  } catch (error) {
    console.log("Error revoking shared key:", error);
    return NextResponse.json({ error: "Failed to revoke recipient keys" }, { status: 500 });
  }
}
