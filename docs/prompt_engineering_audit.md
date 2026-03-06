# Prompt Engineering Audit — [ai-engine.ts](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts)

> Audit date: 2026-03-06 · Framework: [Prompt Engineering Skill](file:///C:/Users/johno/.gemini/antigravity/skills/prompt-engineering/SKILL.md) principles

---

## Overall Verdict: **B+** — Solid foundation, with targeted fixes that would push it to A-tier

The prompt architecture in this file is **well above average** for a vibe-coded bot. It uses structured data blocks, situational guidance, and multi-pass rewrite guards. The issues below are refinements, not rewrites.

---

## ✅ What's Already Done Well

| Technique | Where | Notes |
|---|---|---|
| **Role Prompting** | L356-368 | Clear identity split ([me](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#522-538) vs `assistant` mode) |
| **Structured Output Blocks** | L300-344 | Delimited `--- BLOCK ---` sections for catalog, knowledge, history, etc. — excellent for grounding |
| **Constraint Setting** | L419-432 | 11 explicit `FINAL RULES` — specific, actionable, no fluff |
| **Situational Mode Switching** | L384-403 | Three-tier reply mode (`short_ack`, `conversational`, `full`) with tailored guidance per mode |
| **Few-Shot (implicit)** | L250-253, L324-326 | Owner sample messages + recent owner replies as style grounding |
| **Multi-pass Safety Net** | L456-472 | Post-generation guards: overreach rewrite + similarity rewrite |
| **Output Format Spec** | L421 | "Produce only the reply text. Nothing else." — clear format constraint |

---

## 🔴 Issues Found

### 1. **No explicit `full` mode guidance** (Severity: High)

The `short_ack` and `conversational` modes get dedicated instruction blocks ([L384-402](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L384-L402)), but `full` mode — the **default and most-used path** — gets zero situational guidance. The model falls back to only `FINAL RULES`, which are generic.

**Fix:** Add a `full` mode block:
```
FULL REPLY MODE:
- This message requires a substantive reply.
- Answer the contact's question or address their topic directly.
- Match the contact's message length proportionally.
- One to three sentences unless the topic demands more.
- If a knowledge block or catalog matches, use it. Otherwise rely on conversational context.
```

---

### 2. **Prompt is assembled via string concatenation — ordering isn't deliberate** (Severity: Medium)

[L405-433](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L405-L433): The system prompt is joined as a flat array. The **order of sections matters** in LLM prompting — models weight the beginning and end more heavily (primacy/recency bias).

Current order:
```
systemPrompt → identity → customRules → style → catalog → knowledge → memoryHints → history → ownerHistory → media → judge → delivery → situational → FINAL RULES
```

**Problems:**
- `FINAL RULES` is at the very end, which is good ✅
- But `identity` (the most important grounding block) is buried after an arbitrary `systemPrompt` that could be empty
- `situationalGuidanceBlock` is sandwiched between `deliveryBlock` and `FINAL RULES` — it should be **immediately before** the final rules for maximum attention
- `judgeBlock` and `deliveryBlock` are informational context but placed late where they compete with instructions

**Recommended order:**
```
identity → customRules → style → judge → delivery → catalog → knowledge → memoryHints → ownerHistory → media → history → situational → FINAL RULES
```

> [!TIP]
> Rule of thumb: **Identity first, context in the middle, instructions last.** The model should know WHO it is before it sees data, and instructions should be the last thing it reads.

---

### 3. **History is double-fed: system prompt AND conversation messages** (Severity: Medium)

History appears in **two places**:
1. Flattened into the system prompt as `--- CONVERSATION THREAD ---` ([L308-318](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L308-L318))
2. As proper multi-turn `conversationMessages` passed to the API ([L435](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L435))

This is redundant token waste and can **confuse the model** — it sees the same conversation twice in different formats, increasing the chance of parroting.

**Fix:** Remove `historyBlock` from the system prompt entirely. The multi-turn `conversationMessages` array already handles this properly.

---

### 4. **`FINAL RULES` contain contradictions** (Severity: Medium)

- Rule 7: *"Match the LENGTH of the contact's message"*
- Rule 10: *"Do NOT end with a question unless the contact explicitly needs help"*
- But `conversational` mode says: *"No questions unless the conversation naturally calls for one"*

These are subtly different thresholds. The model has to reconcile "explicitly needs help" vs "naturally calls for one" — this creates ambiguity.

**Fix:** Make it one consistent rule:
```
Do NOT end with a question unless the contact asked you a question or explicitly requested help.
```

---

### 5. **`SHORT ACKNOWLEDGEMENT REWRITE` prompt lacks few-shot examples** (Severity: Medium)

[L186-198](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L186-L198): The rewrite prompt tells the model what to do but gives no examples. For a task this constrained (2-6 word reply), few-shot examples are critical.

**Fix:**
```
Examples of good short acknowledgements:
- "lol fr" → "😂 fr"
- "that's wild" → "no cap"
- "haha okay" → "bet 😂"
```

---

### 6. **No negative examples in `FINAL RULES`** (Severity: Low)

The skill emphasizes specifying what to **avoid** with concrete examples. Rules 2 and 3 say "no canned phrases" and "no fake empathy" but only Rule 2 gives examples. Rule 9 ("don't parrot") has no examples.

**Fix:** Add 2-3 concrete bad-output examples:
```
BAD (parroting): Contact says "The weather is nice today" → "Yeah the weather is really nice today!"
GOOD: Contact says "The weather is nice today" → "Fr, perfect day to go outside 🔥"
```

---

### 7. **[detectSentiment](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#522-538) is naive keyword matching — mislabels sarcasm and negation** (Severity: Low)

[L522-537](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L522-L537): `"I don't hate it"` → high sentiment. `"Not urgent at all"` → high sentiment. This gates the entire reply mode logic.

> [!NOTE]
> This isn't strictly a prompt engineering issue, but it's upstream of prompt selection and directly affects which prompt path fires.

**Fix:** Either:
- Accept the limitation and document it, OR
- Move sentiment detection to the **judge** (which already runs an LLM) and pass it as `judgeResult.sentiment`

---

### 8. **[hasOpinionOrStance](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#55-74) has false-positive-heavy keywords** (Severity: Low)

[L60-67](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#L60-L67): Words like `"people"`, `"always"`, `"never"`, `"good"`, `"bad"` are extremely common in non-opinion messages. `"Good morning"` triggers opinion mode. `"People are here"` triggers opinion mode.

**Fix:** Require at least 2 opinion words, or pair them with sentiment modifiers (e.g., `"so good"`, `"really bad"` instead of standalone `"good"`, `"bad"`).

---

## 📊 Audit Summary

| Category | Score | Notes |
|---|---|---|
| **Role/Identity** | 9/10 | Clean [me](file:///c:/CreativeOS/01_Projects/Code/Personal_Stuff/WhatsAPP%20autoreply/2025-12-21_JStarReplyBot/src/main/ai-engine.ts#522-538) vs `assistant` split |
| **Task Clarity** | 7/10 | Missing `full` mode guidance |
| **Constraints** | 8/10 | Good but has subtle contradictions |
| **Output Format** | 9/10 | "Only reply text" + rewrite guards |
| **Few-Shot Examples** | 5/10 | Style samples exist but rewrite prompts lack examples |
| **Prompt Structure/Ordering** | 6/10 | Flat join, no deliberate ordering by importance |
| **Redundancy** | 5/10 | History is double-fed |
| **Error Handling** | 8/10 | Multi-pass rewrite is smart |

---

## 🎯 Priority Action Items

1. **Add `full` mode guidance block** — biggest bang for effort
2. **Remove `historyBlock` from system prompt** — stop double-feeding history
3. **Reorder prompt sections** — identity first, instructions last
4. **Add few-shot examples to rewrite prompts** — especially `SHORT ACKNOWLEDGEMENT REWRITE`
5. **Unify question rules** across modes — eliminate contradiction
