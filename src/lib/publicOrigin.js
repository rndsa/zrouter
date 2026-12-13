// ─── Public origin resolution ─────────────────────────────────────────────
// Single source of truth for every URL the app SHOWS or HANDS to a user:
// the endpoint base URL on the dashboard, share links, the public share
// page's baseUrl, client config snippets and copy buttons.
//
// Why this exists: `new URL(request.url).origin` is NOT safe to display.
// Under the standalone server the request URL may carry the server's bind
// address (e.g. http://0.0.0.0:20128), which is meaningless to a browser or
// a share recipient. The address the user actually used is in the request
// headers, so the origin is derived from them first:
//
//   1. Request:  protocol = x-forwarded-proto (fallback: request protocol)
//                host     = x-forwarded-host  (fallback: Host header)
//   2. Config:   env BASE_URL / PUBLIC_URL / NEXT_PUBLIC_BASE_URL
//   3. Config:   env HOSTNAME when it is a real hostname
//   4. Fallback: http://localhost:<PORT>
//
// Nothing deployment-specific is hardcoded: the same build shows
// https://<tunnel-domain>/v1 behind a tunnel, the LAN IP on a LAN, and
// localhost on a local machine — always matching how it was accessed.

const UNSPECIFIED_HOSTNAMES = new Set(["0.0.0.0", "::", ""]);

function firstValue(value) {
  // Forwarding headers can be comma-joined lists; the first entry is the
  // outermost (client-facing) one.
  return String(value || "").split(",")[0].trim();
}

function headerGet(request, name) {
  try {
    return request?.headers?.get?.(name) || "";
  } catch {
    return "";
  }
}

function appPort() {
  return process.env.PORT || process.env.UPDATER_APP_PORT || "20128";
}

// Split "host[:port]" / "[v6][:port]" into { hostname, port }.
function splitHostPort(host) {
  const h = String(host || "").trim();
  if (!h) return { hostname: "", port: "" };
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    if (end === -1) return { hostname: h, port: "" };
    const hostname = h.slice(0, end + 1);
    const rest = h.slice(end + 1);
    return { hostname, port: rest.startsWith(":") ? rest.slice(1) : "" };
  }
  const firstColon = h.indexOf(":");
  if (firstColon !== -1 && firstColon === h.lastIndexOf(":")) {
    return { hostname: h.slice(0, firstColon), port: h.slice(firstColon + 1) };
  }
  return { hostname: h, port: "" };
}

// A bind address (0.0.0.0 / ::) is never a usable public host: swap it for
// localhost, keeping any port. Returns "" when there is no host at all.
export function sanitizeHost(rawHost) {
  const { hostname, port } = splitHostPort(rawHost);
  if (!hostname) return "";
  const bare = hostname.replace(/^\[|\]$/g, "");
  const usable = UNSPECIFIED_HOSTNAMES.has(bare) ? "localhost" : hostname;
  return port ? `${usable}:${port}` : usable;
}

// Sanitize an origin string ("http://0.0.0.0:20128") the same way.
export function sanitizeOrigin(origin) {
  try {
    const url = new URL(origin);
    const host = sanitizeHost(url.host);
    return host ? `${url.protocol}//${host}` : "";
  } catch {
    return "";
  }
}

function requestProtocol(request) {
  const forwarded = firstValue(headerGet(request, "x-forwarded-proto"));
  if (forwarded) return forwarded.replace(/:$/, "");
  const rawUrl = request?.url || request?.nextUrl?.href || "";
  try {
    return new URL(rawUrl).protocol.replace(/:$/, "") || "http";
  } catch {
    return "http";
  }
}

function requestUrlHost(request) {
  const rawUrl = request?.url || request?.nextUrl?.href || "";
  try {
    return new URL(rawUrl).host || "";
  } catch {
    return "";
  }
}

// Origin derived from the incoming request's headers, or "" when the
// request carries no usable host information.
export function getRequestOrigin(request) {
  if (!request) return "";
  const host = sanitizeHost(
    firstValue(headerGet(request, "x-forwarded-host")) ||
      headerGet(request, "host") ||
      requestUrlHost(request)
  );
  if (!host) return "";
  return `${requestProtocol(request)}://${host}`;
}

// Origin from configuration only (no request): explicit public URL env
// first, then a configured hostname, then localhost.
export function getConfiguredOrigin() {
  const envUrl =
    process.env.BASE_URL || process.env.PUBLIC_URL || process.env.NEXT_PUBLIC_BASE_URL || "";
  if (envUrl) {
    const clean = String(envUrl).trim().replace(/\/+$/, "");
    return sanitizeOrigin(clean) || clean;
  }
  const configuredHost = sanitizeHost(process.env.HOSTNAME || "");
  if (configuredHost && configuredHost !== "localhost") {
    return `http://${configuredHost}`;
  }
  return `http://localhost:${appPort()}`;
}

// The public origin for this request: how the caller reached us wins, so a
// dashboard behind a tunnel shows the tunnel URL and a LAN visit shows the
// LAN address. Falls back to configuration when there is no request.
export function getPublicOrigin(request) {
  return getRequestOrigin(request) || getConfiguredOrigin();
}

// OpenAI-compatible endpoint base URL for display/copy, e.g.
// "https://router.example.com/v1".
export function getEndpointBaseUrl(request) {
  return `${getPublicOrigin(request)}/v1`;
}

// ─── Fase 8 + 26: share origin ("Domain Berbagi"), two explicit modes ────
// Mode "router" (default): share links and the recipient endpoint use the
// router's own domain — the request-derived origin (Fase 3). Mode
// "custom": the owner dedicates a separate public origin to sharing, so
// the main router domain stays private; every URL handed to a share
// RECIPIENT uses it, and the dashboard guard locks that host down.
// Dashboard-facing URLs always use the origin the dashboard itself was
// reached through. The mode is stored explicitly (shareDomainMode);
// settings saved before Fase 26 migrate by value: empty shareDomain =
// "router", filled = "custom".

// Normalize an owner-typed share origin: accepts a full origin
// ("https://api.example.com") or a bare host ("api.example.com"), and
// returns a clean origin or "" when unusable.
export function normalizeShareDomain(value) {
  let v = String(value || "").trim().replace(/\/+$/, "");
  if (!v) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  return sanitizeOrigin(v) || "";
}

// Resolve the effective share mode from a settings object. An explicit
// stored mode wins; anything else migrates from the legacy value
// (filled shareDomain = "custom", empty = "router").
export function resolveShareDomainMode(settings) {
  const mode = settings?.shareDomainMode;
  if (mode === "router" || mode === "custom") return mode;
  return normalizeShareDomain(settings?.shareDomain) ? "custom" : "router";
}

// Origin handed to share recipients. Accepts the settings object (Fase
// 26) or a bare shareDomain string (legacy callers/tests).
export function getShareOrigin(request, settings) {
  if (settings && typeof settings === "object") {
    if (resolveShareDomainMode(settings) === "custom") {
      const custom = normalizeShareDomain(settings.shareDomain);
      if (custom) return custom;
    }
    return getPublicOrigin(request);
  }
  return normalizeShareDomain(settings) || getPublicOrigin(request);
}

// Hostname of the dedicated share origin, or "" when mode is "router"
// (no host is locked down then — the dashboard stays normal on the
// router domain). The dashboard guard compares the request Host against
// this to lock the share host down to share + inference routes only.
// Accepts the settings object or a bare origin/domain string.
export function getShareDomainHost(settings) {
  if (settings && typeof settings === "object" && resolveShareDomainMode(settings) !== "custom") {
    return "";
  }
  const origin = normalizeShareDomain(
    settings && typeof settings === "object" ? settings.shareDomain : settings
  );
  if (!origin) return "";
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return "";
  }
}
