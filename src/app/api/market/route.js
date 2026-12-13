import { NextResponse } from "next/server";
import {
  getApiKeyById,
  createApiKey,
  deleteApiKey,
  listMarketPackages,
  createMarketPackage,
  getApiKeysByPackage,
  getUsageDetailsByApiKeys,
} from "@/lib/localDb";
import { getActivityByKeyIds } from "@/lib/db/repos/usageRepo.js";
import { getConsistentMachineId } from "@/shared/utils/machineId";

export const dynamic = "force-dynamic";

// ─── Fase 8: Market — paket jualan API, dikelola MANUAL oleh pemilik ─────
// Tidak ada etalase publik dan tidak ada pembayaran di dalam sistem:
// pemilik menjual lewat jalurnya sendiri, tab Market hanya menerbitkan
// key berjatah paket dan menegakkan jatahnya. Harga murni label tampil.

const INT_FIELDS = [
  ["rpm", 100_000],
  ["perDay", 1_000_000_000],
  ["perDayTokens", 1_000_000_000_000],
  ["activeDays", 3650],
  ["stock", 100_000],
];

export function validatePackageInput(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { ok: false, error: "Package name is required" };
    }
    out.name = body.name.trim().slice(0, 80);
  }
  if (body.priceAmount !== undefined) {
    if (body.priceAmount === null || body.priceAmount === "") out.priceAmount = null;
    else if (typeof body.priceAmount === "number" && Number.isFinite(body.priceAmount) && body.priceAmount >= 0) out.priceAmount = body.priceAmount;
    else return { ok: false, error: "Price must be a number ≥ 0" };
  }
  if (body.priceCurrency !== undefined) {
    if (body.priceCurrency === null) out.priceCurrency = "";
    else if (typeof body.priceCurrency === "string") out.priceCurrency = body.priceCurrency.trim().slice(0, 12);
    else return { ok: false, error: "Currency must be text" };
  }
  for (const [field, cap] of INT_FIELDS) {
    if (body[field] !== undefined) {
      const v = body[field];
      if (v === null || v === "") out[field] = null;
      else if (Number.isInteger(v) && v >= 1 && v <= cap) out[field] = v;
      else return { ok: false, error: `${field} must be an integer between 1 and ${cap} or empty` };
    }
  }
  if (body.allowedModels !== undefined) {
    let list = body.allowedModels;
    if (typeof list === "string") list = list.split(",").map((s) => s.trim()).filter(Boolean);
    if (!Array.isArray(list) || list.some((m) => typeof m !== "string" || !m.trim() || m.length > 200) || list.length > 200) {
      return { ok: false, error: "Invalid model list" };
    }
    out.allowedModels = list.map((m) => m.trim());
  }
  if (body.parentKeyId !== undefined) {
    if (typeof body.parentKeyId !== "string" || !body.parentKeyId) {
      return { ok: false, error: "A parent key must be selected" };
    }
    out.parentKeyId = body.parentKeyId;
  }
  for (const flag of ["isActive", "isPaused"]) {
    if (body[flag] !== undefined) {
      if (typeof body[flag] !== "boolean") return { ok: false, error: `${flag} must be a boolean` };
      out[flag] = body[flag];
    }
  }
  // Fase 9: package config — buyer note + per-package system prompt.
  if (body.buyerNote !== undefined) {
    if (body.buyerNote === null) out.buyerNote = "";
    else if (typeof body.buyerNote === "string" && body.buyerNote.length <= 2000) out.buyerNote = body.buyerNote;
    else return { ok: false, error: "Buyer note must be text of at most 2000 characters" };
  }
  if (body.prompt !== undefined) {
    if (body.prompt === null) out.prompt = "";
    else if (typeof body.prompt === "string" && body.prompt.length <= 8000) out.prompt = body.prompt;
    else return { ok: false, error: "Package system prompt must be text of at most 8000 characters" };
  }
  // Fase 9: create with a dedicated key owned by the package itself.
  // Only meaningful at creation; ignored on PATCH.
  if (body.ownKey !== undefined) {
    if (typeof body.ownKey !== "boolean") return { ok: false, error: "ownKey must be a boolean" };
    out.ownKey = body.ownKey;
  }
  return { ok: true, value: out };
}

async function packageWithBuyers(pkg) {
  const buyers = await getApiKeysByPackage(pkg.id);
  const details = await getUsageDetailsByApiKeys(buyers.map((b) => b.key).filter(Boolean));
  // Fase 11: request counts & last-active come from ADMISSION activity
  // (recorded for every admitted request) — buyers on providers that
  // never report token usage no longer read as permanently idle.
  // Tokens still come from usageHistory, as-is.
  const activity = await getActivityByKeyIds(buyers.map((b) => b.id));
  const buyerRows = buyers.map((b) => ({
    id: b.id,
    name: b.name,
    createdAt: b.createdAt,
    isActive: b.isActive,
    issuedClientIp: b.issuedClientIp || null,
    expiresAt: b.limits?.expiresAt || null,
    requests: activity[b.id]?.requests ?? 0,
    tokens: details[b.key]?.tokens ?? 0,
    requestsToday: activity[b.id]?.requestsToday ?? 0,
    lastActive: activity[b.id]?.lastActive ?? null,
  }));
  return {
    ...pkg,
    buyers: buyerRows,
    buyersTotal: buyers.length,
    buyersActive: buyers.filter((b) => b.isActive).length,
    // Fase 9: per-package usage summary (real recorded usage, as-is).
    totalRequests: buyerRows.reduce((sum, b) => sum + (b.requests || 0), 0),
    totalTokens: buyerRows.reduce((sum, b) => sum + (b.tokens || 0), 0),
  };
}

// GET /api/market - packages + buyers + simple sales summary
export async function GET() {
  try {
    const packages = await listMarketPackages();
    const full = [];
    let totalBuyers = 0;
    let totalRequests = 0;
    let totalTokens = 0;
    for (const pkg of packages) {
      const withBuyers = await packageWithBuyers(pkg);
      totalBuyers += withBuyers.buyersTotal;
      totalRequests += withBuyers.totalRequests;
      totalTokens += withBuyers.totalTokens;
      full.push(withBuyers);
    }
    return NextResponse.json({
      packages: full,
      summary: {
        activePackages: packages.filter((p) => p.isActive).length,
        totalPackages: packages.length,
        totalBuyers,
        totalRequests,
        totalTokens,
      },
    });
  } catch (error) {
    console.log("Error listing market packages:", error);
    return NextResponse.json({ error: "Failed to load packages" }, { status: 500 });
  }
}

// POST /api/market - create a package. Two parent modes (Fase 9):
//  - ownKey: true → the server mints a dedicated template key owned by
//    the package alone ("Paket: <name>"), separate from the user's keys;
//  - otherwise parentKeyId must name an existing non-private top-level key.
export async function POST(request) {
  let createdKeyId = null;
  try {
    const body = await request.json().catch(() => ({}));
    const checked = validatePackageInput(body);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const data = checked.value;
    if (data.ownKey) {
      // A share template: the key itself is not a usable credential, only
      // its buyer children are — so the package quota can never be
      // bypassed by using the package key directly.
      const machineId = await getConsistentMachineId();
      const key = await createApiKey(`Paket: ${data.name}`, machineId, { keyMode: "share" });
      createdKeyId = key.id;
      data.parentKeyId = key.id;
      data.ownsKey = true;
    } else {
      if (!data.parentKeyId) {
        return NextResponse.json({ error: "A parent key must be selected" }, { status: 400 });
      }
      const parent = await getApiKeyById(data.parentKeyId);
      if (!parent) return NextResponse.json({ error: "Parent key not found" }, { status: 404 });
      if (parent.parentKeyId) {
        return NextResponse.json({ error: "The parent key must be a top-level key, not a recipient key" }, { status: 400 });
      }
      // Fase 5 rule, extended to selling: a private key can never be sold.
      if (parent.isPrivate) {
        return NextResponse.json({ error: "Private keys cannot be sold" }, { status: 403 });
      }
    }
    const pkg = await createMarketPackage(data);
    return NextResponse.json({ package: await packageWithBuyers(pkg) }, { status: 201 });
  } catch (error) {
    console.log("Error creating market package:", error);
    // Do not leak an orphaned dedicated key when package creation fails.
    if (createdKeyId) { try { await deleteApiKey(createdKeyId); } catch { /* best effort */ } }
    return NextResponse.json({ error: "Failed to create the package" }, { status: 500 });
  }
}
