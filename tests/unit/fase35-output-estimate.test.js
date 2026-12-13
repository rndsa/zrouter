import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
  trackPendingRequest: vi.fn(),
}));

const { resolveUsageForRecording } = await import("../../open-sse/handlers/chatCore/requestDetail.js");
const { measureResponseContentLength, shouldEstimateOutputTokens, estimateInputTokens } =
  await import("../../open-sse/utils/usageTracking.js");

const ARGS = JSON.stringify({ daftar: "kata, ".repeat(120), ringkasan: "paragraf ".repeat(40) });

describe("Fase 35 output estimate counts the full response", () => {
  it("measures OpenAI tool call arguments (non-streaming)", () => {
    const len = measureResponseContentLength({
      choices: [{ message: { content: null, tool_calls: [{ function: { name: "catat", arguments: ARGS } }] } }],
    });
    expect(len).toBeGreaterThan(ARGS.length);
  });

  it("measures Claude tool_use input + thinking blocks", () => {
    const len = measureResponseContentLength({
      content: [
        { type: "thinking", thinking: "pikir ".repeat(100) },
        { type: "tool_use", name: "catat", input: { daftar: "kata, ".repeat(120) } },
      ],
    });
    expect(len).toBeGreaterThan(1200);
  });

  it("measures streaming deltas: partial_json + reasoning alias", () => {
    expect(measureResponseContentLength({ delta: { type: "input_json_delta", partial_json: ARGS } }))
      .toBe(ARGS.length);
    expect(measureResponseContentLength({ choices: [{ delta: { reasoning: "x".repeat(400) } }] }))
      .toBe(400);
    expect(measureResponseContentLength({
      choices: [{ delta: { tool_calls: [{ function: { name: "catat", arguments: ARGS } }] } }],
    })).toBeGreaterThan(ARGS.length);
  });

  it("tool-call turn no longer records 6 output tokens", () => {
    const len = measureResponseContentLength({
      choices: [{ message: { content: "", tool_calls: [{ function: { name: "catat", arguments: ARGS } }] } }],
    });
    const r = resolveUsageForRecording({ prompt_tokens: 2000, completion_tokens: 0 }, { messages: [] }, len);
    expect(r.completion_tokens).toBeGreaterThan(200);
  });

  it("placeholder completion=1 with long response is re-estimated, real prompt kept", () => {
    const r = resolveUsageForRecording({ prompt_tokens: 350000, completion_tokens: 1 }, null, 4000);
    expect(r.prompt_tokens).toBe(350000);
    expect(r.completion_tokens).toBe(1000);
    expect(r.estimated).toBe(true);
  });

  it("real upstream usage still wins (SubQ)", () => {
    const r = resolveUsageForRecording({ prompt_tokens: 69, completion_tokens: 874 }, null, 589);
    expect(r.completion_tokens).toBe(874);
    expect(r.estimated).toBeUndefined();
  });

  it("short real answer is not inflated", () => {
    expect(shouldEstimateOutputTokens(6, 24, { promptTokens: 100 })).toBe(false);
    const r = resolveUsageForRecording({ prompt_tokens: 100, completion_tokens: 6 }, null, 24);
    expect(r.completion_tokens).toBe(6);
  });

  it("input estimate does not explode on base64 images", () => {
    const body = { messages: [{ role: "user", content: [
      { type: "image_url", image_url: { url: "data:image/png;base64," + "A".repeat(400000) } },
      { type: "text", text: "halo" },
    ] }] };
    expect(estimateInputTokens(body)).toBeLessThan(2000);
  });
});
