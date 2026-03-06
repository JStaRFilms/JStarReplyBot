# Task: Fix Contact Access Control and Pre-Judge Gating

**Objective:** Make contact access control behave exactly as intended: whitelist means reply only to those contacts, blacklist means never reply to those contacts, and blocked contacts must never reach queueing, judging, draft generation, or reply generation.

**Priority:** High

**Category:** Bug Fix / Refactor

---

## Current Problem

The current implementation does not treat `whitelist` as an exclusive allowlist.

Present behavior:
- `blacklist` hard-blocks contacts.
- `whitelist` only force-allows matching contacts.
- non-whitelisted contacts can still pass through if they are not blacklisted and are not filtered by `ignoreGroups`, `ignoreStatuses`, or `unsavedContactsOnly`.

This causes contacts outside the whitelist to still:
- enter `SmartQueue`,
- get judged by `conversationJudgeService`,
- generate drafts,
- or generate/send replies.

There is also a UI/state sync issue in Settings:
- the whitelist/blacklist arrays are initialized once from store state,
- but settings load asynchronously later,
- so the Contacts tab can display stale or empty lists even when saved values exist.

---

## Repo Facts

### Relevant runtime behavior
- Contact filtering happens in `src/main/whatsapp.ts` inside `shouldReply(...)`.
- Current logic:
  - blacklist check first,
  - whitelist early-allow second,
  - then other filters,
  - then default allow.
- Judge execution starts later in `processAggregatedMessages(...)` after the message already passed the filter.

### Relevant UI behavior
- Contacts tab whitelist/blacklist state lives in local React state in `src/renderer/src/pages/Settings.tsx`.
- Those local arrays are not resynced when store settings load.

---

## Functional Requirements

### REQ-001: Exclusive whitelist semantics
- If `settings.whitelist.length > 0`, only contacts present in the whitelist may enter automation.
- Any non-whitelisted contact must be blocked before queueing and before any judge or AI step.
- Matching should support both:
  - raw WhatsApp ID form like `2348012345678@c.us`
  - normalized number form like `2348012345678`

### REQ-002: Blacklist semantics
- Blacklist must remain a hard block.
- Blacklist must win over whitelist if a number appears in both lists.

### REQ-003: Pre-judge hard stop
- When a contact is blocked by access-control rules, the app must stop before:
  - SmartQueue buffering,
  - conversation judge,
  - draft generation,
  - reply generation,
  - send attempts.

### REQ-004: Accurate Settings UI hydration
- The Contacts tab must reflect the actual saved whitelist/blacklist values after async settings load.
- Opening Settings after app boot must show the real persisted lists, not stale defaults.

### REQ-005: Logging clarity
- Add explicit debug logs for access-control outcomes so logs make it obvious why a message was blocked.
- Expected cases:
  - `Blocked by blacklist`
  - `Blocked by whitelist-only mode`
  - `Allowed by whitelist`
  - existing saved-contact/group/status logs may remain

### REQ-006: Preserve existing non-access-control filters
- `ignoreGroups`, `ignoreStatuses`, and `unsavedContactsOnly` should still work.
- When whitelist is non-empty:
  - whitelist should decide admission first after blacklist,
  - then existing downstream filters should only apply if product intent still requires them.
- Default choice for this task:
  - whitelist is the strongest allowlist after blacklist and bypasses group/status/unsaved filters for matching contacts, consistent with current “always allow” wording.

---

## Technical Requirements

### TECH-001: Centralize access-control decision
- Keep filtering logic in one clear function, ideally `shouldReply(...)` or a small helper used by it.
- Avoid duplicating whitelist/blacklist semantics across queueing, judging, and sending code.

### TECH-002: Normalize identifiers consistently
- Normalize contact IDs once for comparisons.
- Support both `@c.us` and `@lid` contacts where possible.
- Do not rely only on `replace('@c.us', '')`; handle non-`@c.us` IDs safely.

### TECH-003: No blocked-contact side effects
- Blocked contacts should not:
  - increment reply-related flow,
  - enqueue buffers,
  - trigger judge calls,
  - create drafts,
  - generate memory embeddings beyond what is intentionally tracked at ingress.

### TECH-004: Keep behavior type-safe
- Pass `pnpm type-check`.
- Do not introduce `any` for the new logic.

---

## Implementation Plan

### Phase 1: Fix runtime semantics
- Update `src/main/whatsapp.ts` filtering logic so:
  - blacklist hard-blocks first,
  - if whitelist is non-empty and contact is not in it, return `false`,
  - if whitelist is non-empty and contact is in it, return `true`,
  - if whitelist is empty, continue with normal filters.
- Add explicit debug logs for whitelist-only blocking.

### Phase 2: Fix Settings hydration
- Update `src/renderer/src/pages/Settings.tsx` so local `whitelist` and `blacklist` state resync from `settings` when async settings load or change.
- Ensure user edits are not lost unexpectedly while typing:
  - only sync when store settings change from load/save,
  - use a straightforward `useEffect` tied to `settings?.whitelist` and `settings?.blacklist`.

### Phase 3: Verify judge never runs for blocked contacts
- Confirm the blocking point is still before `queueService.enqueue(...)`.
- Confirm blocked contacts cannot produce logs like:
  - `Processing aggregated query`
  - `Generated auto_reply reply`
  - `Generated draft reply`
  - `Draft queued for approval`

### Phase 4: Add regression checks
- Test with:
  - whitelist populated,
  - whitelist empty,
  - blacklist only,
  - same number in both lists,
  - `@c.us` and `@lid` IDs if available.

---

## Files to Modify

| File | Action | Purpose |
|------|--------|---------|
| `src/main/whatsapp.ts` | Modify | Enforce exclusive whitelist semantics and pre-judge blocking |
| `src/renderer/src/pages/Settings.tsx` | Modify | Fix whitelist/blacklist hydration and display correctness |

---

## Acceptance Criteria

- A contact not in the whitelist cannot reach queueing when whitelist has at least one entry.
- A blacklisted contact is always blocked, even if also whitelisted.
- A whitelisted contact is still allowed.
- A blocked contact never reaches judge or reply generation.
- Settings page correctly shows saved whitelist/blacklist values after app load.
- Logs clearly indicate why a contact was blocked.
- `pnpm type-check` passes.

---

## Reference Notes For The Implementer

### Meaning of `Error: Judge blocked auto-reply`
This error currently means:
- the contact already passed the initial contact filter,
- the conversation judge ran,
- the judge returned `shouldAutoReply = false`,
- and there was no draft path enabled for that case.

It does **not** mean the main reply model already generated a message.
The code returns early before `generateAIReply(...)` when this happens.

Relevant current branch:
- in `src/main/whatsapp.ts`, the code checks:
  - `if (!judgeResult.shouldAutoReply && !shouldCreateDraft) return skipped/error`
  - only after that does it call `generateAIReply(...)`.

So if whitelist-only mode is fixed correctly, non-whitelisted contacts should never produce this error because they should never reach the judge at all.

---

## Suggested Validation Log Scenarios

1. Whitelist contains only `2348165305083`
- Incoming from `2348165305083`:
  - expect `Allowed by whitelist`
  - normal queue/judge flow may continue
- Incoming from `2348038004334`:
  - expect `Blocked by whitelist-only mode`
  - no queue/judge/reply logs after that

2. Blacklist contains `2348165305083`
- Incoming from that number:
  - expect `Blocked by blacklist`
  - no queue/judge/reply logs

3. Whitelist empty
- Existing filters should behave normally again.

---

## Deliverable

Provide:
- the code changes,
- a short summary of exact whitelist/blacklist semantics after the fix,
- and one log excerpt demonstrating that a non-whitelisted contact is stopped before judge execution.

---

*Generated using Takomi `vibe-spawnTask` style for agent handoff.*
