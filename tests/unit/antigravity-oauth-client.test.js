// Guards: Google/Antigravity OAuth credentials come from env, never embedded.
import { describe, it, expect, vi, afterEach } from "vitest";

const ENV_KEYS = [
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "ANTIGRAVITY_OAUTH_CLIENT_ID",
  "ANTIGRAVITY_OAUTH_CLIENT_SECRET",
];

afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  vi.resetModules();
});

describe("google/antigravity oauth client (env-based)", () => {
  it("defaults to empty when env is not set", async () => {
    vi.resetModules();
    const { ANTIGRAVITY_OAUTH_CLIENT, GOOGLE_OAUTH_CLIENT } = await import("../../open-sse/providers/shared.js");
    expect(ANTIGRAVITY_OAUTH_CLIENT).toEqual({ clientId: "", clientSecret: "" });
    expect(GOOGLE_OAUTH_CLIENT).toEqual({ clientId: "", clientSecret: "" });
  });

  it("reads credentials from environment", async () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "test-google-id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-google-secret";
    process.env.ANTIGRAVITY_OAUTH_CLIENT_ID = "test-ag-id";
    process.env.ANTIGRAVITY_OAUTH_CLIENT_SECRET = "test-ag-secret";
    vi.resetModules();
    const { ANTIGRAVITY_OAUTH_CLIENT, GOOGLE_OAUTH_CLIENT } = await import("../../open-sse/providers/shared.js");
    expect(GOOGLE_OAUTH_CLIENT).toEqual({ clientId: "test-google-id", clientSecret: "test-google-secret" });
    expect(ANTIGRAVITY_OAUTH_CLIENT).toEqual({ clientId: "test-ag-id", clientSecret: "test-ag-secret" });
    const ag = (await import("../../open-sse/providers/registry/antigravity.js")).default;
    expect(ag.transport.clientId).toBe("test-ag-id");
    const gemini = (await import("../../open-sse/providers/registry/gemini.js")).default;
    const gc = (await import("../../open-sse/providers/registry/gemini-cli.js")).default;
    expect(gemini.transport.clientSecret).toBe("test-google-secret");
    expect(gc.transport.clientSecret).toBe("test-google-secret");
  });

  it("requireOAuthClient throws a clear not-configured error", async () => {
    vi.resetModules();
    const { requireOAuthClient, GOOGLE_OAUTH_CLIENT } = await import("../../open-sse/providers/shared.js");
    expect(() => requireOAuthClient(GOOGLE_OAUTH_CLIENT, "GOOGLE_OAUTH", "Gemini"))
      .toThrow(/belum dikonfigurasi/);
  });

  it("no embedded Google OAuth secret pattern in oauth constants", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const { dirname, join } = await import("node:path");
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(join(here, "../../src/lib/oauth/constants/oauth.js"), "utf8");
    expect(src).toContain("...ANTIGRAVITY_OAUTH_CLIENT");
    expect(src).toContain("...GOOGLE_OAUTH_CLIENT");
    expect(src).not.toMatch(/GOCSPX-/);
    expect(src).not.toMatch(/apps\.googleusercontent\.com/);
  });
});
