import { NextResponse } from "next/server";
import {
  getApiKeyById,
  getMarketPackageById,
  getApiKeysByPackage,
  createChildApiKey,
} from "@/lib/localDb";

export const dynamic = "force-dynamic";

// POST /api/market/[id]/issue - the owner issues ONE buyer key by hand.
// Body: { buyerName }. The secret is returned exactly here, once; the
// owner hands it to the buyer through their own (manual) channel —
// there is deliberately no public claim page or link.
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const pkg = await getMarketPackageById(id);
    if (!pkg) return NextResponse.json({ error: "Package not found" }, { status: 404 });
    if (!pkg.isActive || pkg.isPaused) {
      return NextResponse.json({ error: "This package is inactive/paused; new keys cannot be issued" }, { status: 409 });
    }
    const body = await request.json().catch(() => ({}));
    const buyerName = typeof body.buyerName === "string" ? body.buyerName.trim().slice(0, 80) : "";
    if (!buyerName) {
      return NextResponse.json({ error: "Buyer name is required" }, { status: 400 });
    }
    const parent = await getApiKeyById(pkg.parentKeyId);
    if (!parent) {
      return NextResponse.json({ error: "The package's parent key no longer exists" }, { status: 409 });
    }
    if (parent.isPrivate) {
      return NextResponse.json({ error: "Private keys cannot be sold" }, { status: 403 });
    }
    if (!parent.isActive) {
      return NextResponse.json({ error: "The package's parent key is inactive" }, { status: 409 });
    }
    if (pkg.stock != null) {
      const buyers = await getApiKeysByPackage(id);
      const active = buyers.filter((b) => b.isActive).length;
      if (active >= pkg.stock) {
        return NextResponse.json({ error: `Package stock is exhausted (${active}/${pkg.stock})` }, { status: 409 });
      }
    }
    const expiresAt = pkg.activeDays
      ? new Date(Date.now() + pkg.activeDays * 86400_000).toISOString()
      : null;
    const child = await createChildApiKey({
      name: buyerName,
      parent,
      issuedClientIp: null, // issued by the owner in the dashboard, not self-serve
      packageId: pkg.id,
      expiresAt,
    });
    return NextResponse.json({
      key: child.key, // shown once — the owner delivers it manually
      buyer: {
        id: child.id,
        name: child.name,
        createdAt: child.createdAt,
        expiresAt,
        packageId: pkg.id,
      },
    }, { status: 201 });
  } catch (error) {
    console.log("Error issuing market key:", error);
    return NextResponse.json({ error: "Failed to issue the key" }, { status: 500 });
  }
}
