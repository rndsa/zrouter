import { NextResponse } from "next/server";
import dns from "node:dns";
import { getSettings } from "@/lib/localDb";
import { normalizeShareDomain, getShareDomainHost } from "@/lib/publicOrigin.js";

export const dynamic = "force-dynamic";

// POST /api/share-admin/check-domain — "Cek domain" (Fase 18).
// Read-only probe of the owner's OWN configured share domain:
//   1. the submitted value must be the SAVED share domain (the guard only
//      locks down the saved host — checking anything else is meaningless);
//   2. DNS must resolve the hostname;
//   3. the origin must answer, the dashboard on that host must be 404
//      (share-host lockdown from Fase 8 actually active), and the
//      inference surface must respond like this server (401/200 on
//      /v1/models without a key).
// Returns a machine status + short reason code; the UI maps them to
// short localized lines. Nothing is written, no redirects are followed,
// and every probe has a short timeout.

const DNS_TIMEOUT_MS = 3000;
const FETCH_TIMEOUT_MS = 4000;

function lookupAll(hostname) {
  return Promise.race([
    dns.promises.lookup(hostname, { all: true }),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("dns timeout")), DNS_TIMEOUT_MS)
    ),
  ]);
}

async function probe(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "user-agent": "zrouter-domain-check" },
    });
    // Status is all we need — never consume an unbounded body.
    try { await res.body?.cancel(); } catch { /* noop */ }
    return res.status;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request) {
  let body = {};
  try { body = await request.json(); } catch { /* empty body */ }

  const origin = normalizeShareDomain(body?.domain);
  if (!origin) {
    return NextResponse.json({ status: "invalid" });
  }
  const host = getShareDomainHost(origin);

  // The guard protects only the SAVED host. A different (unsaved) value
  // cannot be meaningfully checked yet.
  const settings = await getSettings().catch(() => null);
  const savedHost = getShareDomainHost(settings);
  if (!savedHost || savedHost !== host) {
    return NextResponse.json({ status: "unsaved", host });
  }

  // 1) DNS
  try {
    const addresses = await lookupAll(host);
    if (!addresses || addresses.length === 0) throw new Error("no addresses");
  } catch {
    return NextResponse.json({ status: "not_connected", reason: "dns", host });
  }

  // 2) Reachability + lockdown + identity probes (fixed paths only).
  let dashboardStatus;
  try {
    dashboardStatus = await probe(`${origin}/dashboard`);
  } catch {
    return NextResponse.json({ status: "not_connected", reason: "unreachable", host });
  }
  if (dashboardStatus !== 404) {
    return NextResponse.json({ status: "not_connected", reason: "unprotected", host });
  }

  let modelsStatus;
  try {
    modelsStatus = await probe(`${origin}/v1/models`);
  } catch {
    return NextResponse.json({ status: "not_connected", reason: "unreachable", host });
  }
  // 401 = this server's API-key gate answered; 200 = local/trusted path.
  // Anything else means the domain lands on some other server.
  if (modelsStatus !== 401 && modelsStatus !== 200) {
    return NextResponse.json({ status: "not_connected", reason: "not_server", host });
  }

  return NextResponse.json({ status: "connected", host });
}
