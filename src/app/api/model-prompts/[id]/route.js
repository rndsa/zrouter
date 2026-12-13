import { NextResponse } from "next/server";
import { updateModelPromptRule, deleteModelPromptRule, getModelPromptRuleById, validatePromptAlias, normalizeAlias, getCombos } from "@/lib/localDb";

export const dynamic = "force-dynamic";

// PATCH /api/model-prompts/[id]  Body: { pattern?, prompt?, isActive?, alias? }
// alias: string sets it, "" or null clears it. The alias lives on the rule,
// so changing the pattern (target model) moves the alias along.
export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const data = {};
    if (body.pattern !== undefined) {
      if (!String(body.pattern).trim()) {
        return NextResponse.json({ error: "Model must not be empty" }, { status: 400 });
      }
      data.pattern = body.pattern;
    }
    if (body.alias !== undefined || body.pattern !== undefined) {
      const existing = await getModelPromptRuleById(id);
      if (!existing) {
        return NextResponse.json({ error: "Rule not found" }, { status: 404 });
      }
      const nextPattern = data.pattern !== undefined ? String(data.pattern) : existing.pattern;
      const nextAlias = body.alias !== undefined ? normalizeAlias(body.alias) : existing.alias;
      if (nextAlias) {
        const combos = await getCombos().catch(() => []);
        const aliasError = await validatePromptAlias(nextAlias, {
          pattern: nextPattern,
          excludeRuleId: id,
          comboNames: combos.map((c) => c.name),
        });
        if (aliasError) {
          return NextResponse.json({ error: aliasError }, { status: 400 });
        }
      }
      if (body.alias !== undefined) data.alias = nextAlias;
    }
    if (body.prompt !== undefined) {
      if (!String(body.prompt).trim()) {
        return NextResponse.json({ error: "Prompt text must not be empty" }, { status: 400 });
      }
      if (String(body.prompt).length > 20000) {
        return NextResponse.json({ error: "Prompt is too long (max 20000 characters)" }, { status: 400 });
      }
      data.prompt = body.prompt;
    }
    if (body.isActive !== undefined) data.isActive = !!body.isActive;
    if (!Object.keys(data).length) {
      return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
    }
    const ok = await updateModelPromptRule(id, data);
    if (!ok) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    return NextResponse.json({ message: "Rule saved" });
  } catch (error) {
    console.log("Error updating model prompt rule:", error);
    return NextResponse.json({ error: "Failed to update the rule" }, { status: 500 });
  }
}

// DELETE /api/model-prompts/[id]
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    const ok = await deleteModelPromptRule(id);
    if (!ok) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    return NextResponse.json({ message: "Rule deleted" });
  } catch (error) {
    console.log("Error deleting model prompt rule:", error);
    return NextResponse.json({ error: "Failed to delete the rule" }, { status: 500 });
  }
}
