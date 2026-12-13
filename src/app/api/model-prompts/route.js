import { NextResponse } from "next/server";
import { listModelPromptRules, createModelPromptRule, validatePromptAlias, normalizeAlias, getCombos } from "@/lib/localDb";

export const dynamic = "force-dynamic";

// Per-model system-prompt rules (Fase 4, "System Prompt" tab).
// Dashboard-auth only.

// GET /api/model-prompts
export async function GET() {
  try {
    const rules = await listModelPromptRules();
    return NextResponse.json({ rules });
  } catch (error) {
    console.log("Error listing model prompt rules:", error);
    return NextResponse.json({ error: "Failed to load rules" }, { status: 500 });
  }
}

// POST /api/model-prompts  Body: { pattern, prompt, alias? }
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const pattern = String(body.pattern || "").trim();
    const prompt = String(body.prompt || "");
    if (!pattern) {
      return NextResponse.json({ error: "Model is required" }, { status: 400 });
    }
    if (!prompt.trim()) {
      return NextResponse.json({ error: "Prompt text is required" }, { status: 400 });
    }
    if (prompt.length > 20000) {
      return NextResponse.json({ error: "Prompt is too long (max 20000 characters)" }, { status: 400 });
    }
    const alias = normalizeAlias(body.alias);
    if (alias) {
      const combos = await getCombos().catch(() => []);
      const aliasError = await validatePromptAlias(alias, {
        pattern,
        comboNames: combos.map((c) => c.name),
      });
      if (aliasError) {
        return NextResponse.json({ error: aliasError }, { status: 400 });
      }
    }
    const rule = await createModelPromptRule({ pattern, prompt, alias });
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error) {
    console.log("Error creating model prompt rule:", error);
    return NextResponse.json({ error: "Failed to create the rule" }, { status: 500 });
  }
}
