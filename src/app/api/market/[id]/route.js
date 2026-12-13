import { NextResponse } from "next/server";
import {
  getApiKeyById,
  getMarketPackageById,
  updateMarketPackage,
  deleteMarketPackage,
  getApiKeysByPackage,
  updateApiKey,
} from "@/lib/localDb";
import { validatePackageInput } from "../route.js";

export const dynamic = "force-dynamic";

// PATCH /api/market/[id] - edit a package (quota, price label, flags).
// Moving a package to another parent key is refused once it has buyers:
// their keys point at the original parent.
export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    const pkg = await getMarketPackageById(id);
    if (!pkg) return NextResponse.json({ error: "Package not found" }, { status: 404 });
    const body = await request.json().catch(() => ({}));
    const checked = validatePackageInput(body, { partial: true });
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const data = checked.value;
    if (data.parentKeyId && data.parentKeyId !== pkg.parentKeyId) {
      const buyers = await getApiKeysByPackage(id);
      if (buyers.length > 0) {
        return NextResponse.json({ error: "This package already has buyers; the parent key cannot be changed" }, { status: 409 });
      }
      const parent = await getApiKeyById(data.parentKeyId);
      if (!parent) return NextResponse.json({ error: "Parent key not found" }, { status: 404 });
      if (parent.parentKeyId) {
        return NextResponse.json({ error: "The parent key must be a top-level key, not a recipient key" }, { status: 400 });
      }
      if (parent.isPrivate) {
        return NextResponse.json({ error: "Private keys cannot be sold" }, { status: 403 });
      }
    }
    const updated = await updateMarketPackage(id, data);
    return NextResponse.json({ package: updated });
  } catch (error) {
    console.log("Error updating market package:", error);
    return NextResponse.json({ error: "Failed to update the package" }, { status: 500 });
  }
}

// DELETE /api/market/[id] - remove a package. Buyer keys are deactivated
// first and keep their (now dangling) packageId, so they stay invalid
// even if reactivated by hand — deleting a package ends its sales.
// Fase 9: a package that owns its key also retires that dedicated key
// (deactivated, left visible in Endpoint for the owner to remove).
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    const pkg = await getMarketPackageById(id);
    if (!pkg) return NextResponse.json({ error: "Package not found" }, { status: 404 });
    const buyers = await getApiKeysByPackage(id);
    for (const buyer of buyers) {
      if (buyer.isActive) await updateApiKey(buyer.id, { isActive: false });
    }
    if (pkg.ownsKey && pkg.parentKeyId) {
      const parent = await getApiKeyById(pkg.parentKeyId);
      if (parent?.isActive) await updateApiKey(parent.id, { isActive: false });
    }
    await deleteMarketPackage(id);
    return NextResponse.json({ message: "Package deleted; buyer keys deactivated", buyersDeactivated: buyers.length });
  } catch (error) {
    console.log("Error deleting market package:", error);
    return NextResponse.json({ error: "Failed to delete the package" }, { status: 500 });
  }
}
