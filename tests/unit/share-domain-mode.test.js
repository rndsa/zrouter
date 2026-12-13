import { describe, expect, it } from "vitest";
import {
  getShareDomainHost,
  getShareOrigin,
  resolveShareDomainMode,
} from "../../src/lib/publicOrigin.js";
import { mergeWithDefaults } from "../../src/lib/db/repos/settingsRepo.js";

// Fase 26: Domain Berbagi = dua pilihan eksplisit. "router" (default):
// link penerima memakai domain router sendiri. "custom": domain terpisah.

const req = {
  url: "http://0.0.0.0:20128/dashboard",
  headers: new Headers({
    host: "zr.example.id",
    "x-forwarded-host": "zr.example.id",
    "x-forwarded-proto": "https",
  }),
};

describe("share domain mode (Fase 26)", () => {
  it("mode router: origin penerima = domain router, walau shareDomain lama terisi", () => {
    const settings = { shareDomainMode: "router", shareDomain: "https://api.lain.id" };
    expect(getShareOrigin(req, settings)).toBe("https://zr.example.id");
    expect(getShareDomainHost(settings)).toBe("");
  });

  it("mode custom: origin penerima = domain berbagi, host terkunci", () => {
    const settings = { shareDomainMode: "custom", shareDomain: "api.lain.id" };
    expect(getShareOrigin(req, settings)).toBe("https://api.lain.id");
    expect(getShareDomainHost(settings)).toBe("api.lain.id");
  });

  it("mode custom tapi domain kosong: jatuh ke domain router", () => {
    const settings = { shareDomainMode: "custom", shareDomain: "" };
    expect(getShareOrigin(req, settings)).toBe("https://zr.example.id");
    expect(getShareDomainHost(settings)).toBe("");
  });

  it("migrasi lama: tanpa mode, shareDomain kosong = router", () => {
    expect(resolveShareDomainMode({ shareDomain: "" })).toBe("router");
    expect(mergeWithDefaults({ shareDomain: "" }).shareDomainMode).toBe("router");
    expect(mergeWithDefaults({}).shareDomainMode).toBe("router");
  });

  it("migrasi lama: tanpa mode, shareDomain terisi = custom", () => {
    expect(resolveShareDomainMode({ shareDomain: "https://api.lain.id" })).toBe("custom");
    expect(mergeWithDefaults({ shareDomain: "https://api.lain.id" }).shareDomainMode).toBe("custom");
  });

  it("mode eksplisit tersimpan tidak ditimpa migrasi", () => {
    expect(
      mergeWithDefaults({ shareDomainMode: "router", shareDomain: "https://api.lain.id" }).shareDomainMode
    ).toBe("router");
    expect(
      mergeWithDefaults({ shareDomainMode: "custom", shareDomain: "" }).shareDomainMode
    ).toBe("custom");
  });

  it("pemanggil lama (string) tetap jalan", () => {
    expect(getShareOrigin(req, "api.lain.id")).toBe("https://api.lain.id");
    expect(getShareOrigin(req, "")).toBe("https://zr.example.id");
    expect(getShareDomainHost("https://api.lain.id")).toBe("api.lain.id");
  });
});
