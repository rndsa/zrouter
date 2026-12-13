import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
}));

const { resolveUsageForRecording } = await import("../../open-sse/handlers/chatCore/requestDetail.js");
const { mergeUsage } = await import("../../open-sse/utils/usageTracking.js");

const BODY = { model: "mr/deepseek-v4.1-flash-abliterated", messages: [{ role: "user", content: "Tes. Balas: OK" }] };

describe("Fase 34 usage recording fallback", () => {
  it("estimates when upstream reports 0/0 (miaw non-streaming)", () => {
    const r = resolveUsageForRecording({ prompt_tokens: 0, completion_tokens: 0 }, BODY, 2);
    expect(r.prompt_tokens).toBeGreaterThan(0);
    expect(r.completion_tokens).toBeGreaterThan(0);
    expect(r.estimated).toBe(true);
  });

  it("estimates when usage is missing entirely", () => {
    const r = resolveUsageForRecording(null, BODY, 8);
    expect(r.prompt_tokens).toBeGreaterThan(0);
    expect(r.completion_tokens).toBeGreaterThan(0);
  });

  it("keeps real upstream usage untouched", () => {
    const r = resolveUsageForRecording({ prompt_tokens: 104, completion_tokens: 16 }, BODY, 2);
    expect(r.prompt_tokens).toBe(104);
    expect(r.completion_tokens).toBe(16);
    expect(r.estimated).toBeUndefined();
  });

  it("strips the 2000-token client buffer from estimated usage before recording", () => {
    const r = resolveUsageForRecording({ prompt_tokens: 2057, completion_tokens: 1, estimated: true }, BODY, 2);
    expect(r.prompt_tokens).toBe(57);
    expect(r.completion_tokens).toBe(1);
  });

  it("real usage trailer beats an injected estimate (SubQ stream)", () => {
    const merged = mergeUsage(
      { prompt_tokens: 2037, completion_tokens: 0, estimated: true },
      { prompt_tokens: 104, completion_tokens: 16 }
    );
    expect(merged.prompt_tokens).toBe(104);
    expect(merged.completion_tokens).toBe(16);
    expect(merged.estimated).toBeUndefined();
  });
});
