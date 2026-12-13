import { NextResponse } from "next/server";
import {
  getApiKeys,
  listAllShareLinks,
} from "@/lib/localDb";
import { shareUrl } from "@/lib/share/shareService.js";
import { getShareOrigin } from "@/lib/publicOrigin.js";
import { getSettings } from "@/lib/localDb";
import { getActivityByKeyIds, isRecipientActive, getTokenUsageByApiKeysSince } from "@/lib/db/repos/usageRepo.js";
import { listShareRecipients } from "@/lib/db/repos/shareRecipientsRepo.js";

export const dynamic = "force-dynamic";

// GET /api/share-admin — one overview for the "API Berbagi" tab: every
// top-level key with its share link, and every issued child key with its
// parent, issue IP and request count. Dashboard-auth only (not in the
// public allow-list).
//
// Fase 11: request/activity numbers come from ADMISSION activity
// (recordKeyActivity: apiKeys.requestCount/lastUsedAt), not from
// usageHistory — recipients used through providers that never report
// token usage previously read as 0 / never active.
// Definitions (honest, Fase 12):
//   childrenTotal  = recipients issued and NOT revoked;
//   childrenActive = recipients who USED their key within the last
//                    24 hours (isRecipientActive) — not "ever used".

export async function GET(request) {
  try {
    // Fase 8: links shown here are for recipients — they carry the
    // dedicated share origin when the owner configured one.
    const settings = await getSettings().catch(() => null);
    const origin = getShareOrigin(request, settings);
    const allKeys = await getApiKeys();
    const byId = new Map(allKeys.map((k) => [k.id, k]));
    const links = await listAllShareLinks();

    // Fase 5: private keys are entirely absent from the sharing tab —
    // not in the key list, not in the link history, and their issued
    // children are not listed either.
    const privateIds = new Set(allKeys.filter((k) => k.isPrivate).map((k) => k.id));
    const parents = allKeys.filter((k) => !k.parentKeyId && !k.isPrivate);
    const children = allKeys.filter((k) => k.parentKeyId && !privateIds.has(k.parentKeyId));
    const activity = await getActivityByKeyIds(allKeys.map((k) => k.id));
    // Fase 27: Pool — kuota token bersama per keluarga berbagi. Terpakai
    // dihitung sejak reset manual owner (tokenQuotaResetAt) dari
    // usageHistory induk + key pool + key lama (market buyer tidak ikut:
    // kuotanya dari paket). Key pool dibuat malas saat penerima pertama
    // datang; di sini hanya ditampilkan bila sudah ada.
    const recipients = await listShareRecipients();
    const poolByParent = {};
    for (const parent of parents) {
      const family = [parent, ...children.filter((c) => c.parentKeyId === parent.id && !c.packageId)];
      const since = parent.limits?.tokenQuotaResetAt || "1970-01-01T00:00:00.000Z";
      const usage = await getTokenUsageByApiKeysSince(family.map((k) => k.key), since);
      const usedById = {};
      let used = 0;
      for (const k of family) { usedById[k.id] = usage[k.key] ?? 0; used += usedById[k.id]; }
      const quota = parent.limits?.tokenQuota ?? null;
      const poolKey = family.find((k) => k.poolKey && k.isActive) || null;
      const legacy = family.filter((k) => k.parentKeyId && !k.poolKey);
      const recips = recipients.filter((r) => r.parentKeyId === parent.id);
      poolByParent[parent.id] = {
        quota,
        used,
        remaining: quota != null ? Math.max(0, quota - used) : null,
        resetAt: parent.limits?.tokenQuotaResetAt || null,
        usedById,
        poolKey: poolKey
          ? { id: poolKey.id, keyPreview: poolKey.key ? `${poolKey.key.slice(0, 10)}…${poolKey.key.slice(-4)}` : "", isActive: poolKey.isActive, requests: activity[poolKey.id]?.requests ?? 0, lastActive: activity[poolKey.id]?.lastActive ?? null, tokensUsed: usedById[poolKey.id] ?? 0 }
          : null,
        legacyCount: legacy.filter((k) => k.isActive).length,
        recipients: recips.map((r) => ({ id: r.id, name: r.name, ip: r.ip, createdAt: r.createdAt, lastSeenAt: r.lastSeenAt })),
        recipientsActive: recips.filter((r) => isRecipientActive(r.lastSeenAt)).length,
      };
    }
    const poolList = Object.values(poolByParent);
    const poolSummary = {
      quota: poolList.some((x) => x.quota == null) ? null : poolList.reduce((a, x) => a + x.quota, 0),
      used: poolList.reduce((a, x) => a + x.used, 0),
      remaining: poolList.some((x) => x.remaining == null) ? null : poolList.reduce((a, x) => a + x.remaining, 0),
      keysActive: parents.filter((k) => k.isActive).length,
      recipientsTotal: poolList.reduce((a, x) => a + x.recipients.length, 0),
      recipientsActive: poolList.reduce((a, x) => a + x.recipientsActive, 0),
      legacyActive: poolList.reduce((a, x) => a + x.legacyCount, 0),
    };

    const linkByKey = new Map();
    for (const link of links) {
      // listAllShareLinks is newest-first; keep the newest per key for the
      // summary and expose the full history separately.
      if (!linkByKey.has(link.apiKeyId)) linkByKey.set(link.apiKeyId, link);
    }

    return NextResponse.json({
      pool: poolSummary,
      keys: parents.map((k) => {
        const link = linkByKey.get(k.id) || null;
        const kids = children.filter((c) => c.parentKeyId === k.id);
        return {
          id: k.id,
          name: k.name,
          keyPreview: k.key ? `${k.key.slice(0, 10)}…${k.key.slice(-4)}` : "",
          keyMode: k.keyMode || "personal",
          // Fase 10: exposed so the tab can ALSO filter client-side
          // (defense in depth — the server filter above already removed
          // private keys, so this is always false in practice).
          isPrivate: !!k.isPrivate,
          isActive: k.isActive,
          maxChildren: k.maxChildren ?? null,
          pool: poolByParent[k.id] || null,
          createdAt: k.createdAt,
          requests: activity[k.id]?.requests ?? 0,
          lastActive: activity[k.id]?.lastActive ?? null,
          childrenTotal: kids.filter((c) => c.isActive).length,
          childrenActive: kids.filter((c) => c.isActive && isRecipientActive(activity[c.id]?.lastActive)).length,
          link: link
            ? {
                id: link.id,
                url: shareUrl(origin, link.token),
                kind: link.kind,
                isActive: link.isActive,
                expiresAt: link.expiresAt,
                lastViewedAt: link.lastViewedAt,
                createdAt: link.createdAt,
                note: link.note || null,
              }
            : null,
        };
      }),
      links: links.filter((l) => !privateIds.has(l.apiKeyId)).map((l) => ({
        id: l.id,
        apiKeyId: l.apiKeyId,
        keyName: byId.get(l.apiKeyId)?.name || "(deleted key)",
        url: shareUrl(origin, l.token),
        kind: l.kind,
        isActive: l.isActive,
        expiresAt: l.expiresAt,
        lastViewedAt: l.lastViewedAt,
        createdAt: l.createdAt,
        note: l.note || null,
      })),
      children: children.map((c) => ({
        id: c.id,
        name: c.name,
        keyPreview: c.key ? `${c.key.slice(0, 10)}…${c.key.slice(-4)}` : "",
        parentId: c.parentKeyId,
        // Fase 10: same defense-in-depth flag as on keys (always false —
        // children of private parents are filtered out above).
        parentPrivate: privateIds.has(c.parentKeyId),
        parentName: byId.get(c.parentKeyId)?.name || "(deleted parent)",
        isActive: c.isActive,
        poolKey: !!c.poolKey,
        packageId: c.packageId || null,
        tokensUsed: poolByParent[c.parentKeyId]?.usedById?.[c.id] ?? 0,
        issuedClientIp: c.issuedClientIp || null,
        createdAt: c.createdAt,
        requests: activity[c.id]?.requests ?? 0,
        lastActive: activity[c.id]?.lastActive ?? null,
      })),
    });
  } catch (error) {
    console.log("Error loading share admin overview:", error);
    return NextResponse.json({ error: "Failed to load the sharing overview" }, { status: 500 });
  }
}
