# Task: Fix Context Amnesia & Hallucination

## Problem
The bot switches context inappropriately (e.g., from "Cars" to "Food") when vague user queries (e.g., "family of 6") could apply to multiple categories. It lacks "Session Topic Persistence".

## Root Cause
- `ai-engine.ts` constructs the prompt with ALL catalog items or RAG results.
- "Family" triggers "Family Meal" (Food) stronger than "SUV" (Cars) if not explicitly guided.
- No history-aware "Current Topic" enforcement.

## Proposed Solution
1.  **Implement `SessionState` in `db.ts`**: Track `currentTopic` | `lastProductCategory`.
2.  **Update `ai-engine.ts`**:
    - Detect "Topic Switch" intent vs "Continuation".
    - If "Continuation", inject a `System Prompt` instruction: *"User is currently discussing [Topic]. Interpret ambiguous queries in this context."*
    - Filter Catalog/RAG context to favor the current topic.

## Implementation Steps
1.  [ ] Modify `db.ts` to add `sessionState` (or piggyback on `messageContext`).
2.  [ ] Create `SessionManager` service to track active topics per contact.
3.  [ ] Update `ai-engine.ts` to read Session Topic and inject it into the System Prompt.
4.  [ ] Verify with "Cars" -> "Family of 6" test case.
