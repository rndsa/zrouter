import { NextResponse } from "next/server";
import { deleteApiKey, getApiKeyById, updateApiKey } from "@/lib/localDb";
import { validateKeyAccessInput } from "@/shared/utils/keyAccess.js";
import { validateKeyPolicyInput } from "@/shared/utils/keyPolicy.js";

// GET /api/keys/[id] - Get single key
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }
    return NextResponse.json({ key });
  } catch (error) {
    console.log("Error fetching key:", error);
    return NextResponse.json({ error: "Failed to fetch key" }, { status: 500 });
  }
}

// PUT /api/keys/[id] - Update key
export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { isActive, access, maxChildren, keyMode, isPrivate } = body;

    const policy = validateKeyPolicyInput(body);
    if (!policy.ok) return NextResponse.json({ error: policy.error }, { status: 400 });

    const existing = await getApiKeyById(id);
    if (!existing) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }

    const updateData = {};
    if (isActive !== undefined) updateData.isActive = isActive;
    // Fase 5: mark/unmark a key as private. Marking takes effect
    // immediately everywhere (links refuse, children denied) without
    // touching the link rows — unmarking restores the previous state.
    if (isPrivate !== undefined) {
      if (typeof isPrivate !== "boolean") {
        return NextResponse.json({ error: "isPrivate must be a boolean" }, { status: 400 });
      }
      if (existing.parentKeyId) {
        return NextResponse.json({ error: "Recipient keys cannot be marked as private" }, { status: 400 });
      }
      // Fase 9: a market package's parent key can never go private — every
      // buyer key under it would be denied at once (Fase 5 child denial).
      // Refuse loudly instead of silently pausing a whole package.
      if (isPrivate === true) {
        const { getMarketPackageByParentKeyId } = await import("@/lib/localDb");
        const pkg = await getMarketPackageByParentKeyId(id);
        if (pkg) {
          return NextResponse.json(
            { error: `This key is the parent of Market package "${pkg.name}". Delete the package first if you want to make this key private.` },
            { status: 403 }
          );
        }
      }
      updateData.isPrivate = isPrivate;
    }
    if (maxChildren !== undefined) {
      if (maxChildren !== null && (!Number.isInteger(maxChildren) || maxChildren < 1 || maxChildren > 10000)) {
        return NextResponse.json({ error: "maxChildren must be null or an integer between 1 and 10000" }, { status: 400 });
      }
      updateData.maxChildren = maxChildren;
    }
    if (access !== undefined) {
      const checked = validateKeyAccessInput(access);
      if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
      updateData.access = checked.value;
    }
    if (policy.value.limits) updateData.limits = policy.value.limits;
    if (policy.value.inject) updateData.inject = policy.value.inject;
    // Fase 4 (API Berbagi tab): switch a key between personal (handoff
    // links) and share template (enroll links). Only safe while the key
    // has no active link and no issued children — revoke those first.
    if (keyMode !== undefined && keyMode !== existing.keyMode) {
      if (!["personal", "share"].includes(keyMode)) {
        return NextResponse.json({ error: "keyMode must be 'personal' or 'share'" }, { status: 400 });
      }
      if (existing.parentKeyId) {
        return NextResponse.json({ error: "Recipient keys cannot have their mode changed" }, { status: 400 });
      }
      const { getActiveShareLinkForKey, getApiKeyChildren } = await import("@/lib/localDb");
      if (await getActiveShareLinkForKey(id)) {
        return NextResponse.json({ error: "Revoke the active link first before changing mode" }, { status: 409 });
      }
      if ((await getApiKeyChildren(id)).length > 0) {
        return NextResponse.json({ error: "This key already has recipients; its mode cannot be changed" }, { status: 409 });
      }
      updateData.keyMode = keyMode;
    }

    const updated = await updateApiKey(id, updateData);

    return NextResponse.json({ key: updated });
  } catch (error) {
    console.log("Error updating key:", error);
    return NextResponse.json({ error: "Failed to update key" }, { status: 500 });
  }
}

// DELETE /api/keys/[id] - Delete API key
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;

    const deleted = await deleteApiKey(id);
    if (!deleted) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Key deleted successfully" });
  } catch (error) {
    console.log("Error deleting key:", error);
    return NextResponse.json({ error: "Failed to delete key" }, { status: 500 });
  }
}
