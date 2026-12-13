import { describe, expect, it } from "vitest";
import { validateKeyPolicyInput } from "../../src/shared/utils/keyPolicy.js";

// Fase 27: kuota token pool berbagi bisa diatur owner; kosong/0 = tanpa
// batas (perilaku lama), angka positif tersimpan apa adanya.
describe("share token quota (Fase 27)", () => {
  it("tokenQuota positif diterima", () => {
    const r = validateKeyPolicyInput({ limits: { tokenQuota: 500000 } });
    expect(r.ok).toBe(true);
    expect(r.value.limits.tokenQuota).toBe(500000);
  });

  it("tokenQuota 0 = tanpa batas (null)", () => {
    const r = validateKeyPolicyInput({ limits: { tokenQuota: 0 } });
    expect(r.ok).toBe(true);
    expect(r.value.limits.tokenQuota).toBeNull();
  });

  it("tokenQuota null membersihkan kuota", () => {
    const r = validateKeyPolicyInput({ limits: { tokenQuota: null } });
    expect(r.ok).toBe(true);
    expect(r.value.limits.tokenQuota).toBeNull();
  });

  it("tokenQuota negatif/desimal ditolak", () => {
    expect(validateKeyPolicyInput({ limits: { tokenQuota: -5 } }).ok).toBe(false);
    expect(validateKeyPolicyInput({ limits: { tokenQuota: 1.5 } }).ok).toBe(false);
  });

  it("limit lain tidak ikut terhapus", () => {
    const r = validateKeyPolicyInput({ limits: { tokenQuota: 1000, perDay: 50 } });
    expect(r.ok).toBe(true);
    expect(r.value.limits).toEqual({ perDay: 50, tokenQuota: 1000 });
  });
});
