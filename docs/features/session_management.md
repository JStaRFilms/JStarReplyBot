# Session Judge And Thread Lifecycle

## Overview
Conversation handling now runs through a session-aware judge before reply generation. The judge combines deterministic lifecycle rules with AI classification to decide whether a thread should auto-reply, create a draft, or pause.

## Architecture
- **Judge:** `src/main/services/conversation-judge.service.ts`
- **Lifecycle State:** `src/main/services/thread-lifecycle.service.ts`
- **Persistence:** `src/main/db.ts`
- **Reply Assembly:** `src/main/ai-engine.ts`
- **Runtime Integration:** `src/main/whatsapp.ts`

## Persistent Thread State
Each contact thread is stored in LowDB under `threadStates` with:
- `status`: `active | paused | dead`
- `pausedAt`
- `deadAt`
- `pauseReason`
- `lastOwnerOutgoingAt`
- `lastIncomingAt`
- `lastAutoReplyAt`
- `lastJudgeSummary`
- rolling mood/session fields used by the judge

Paused and dead states survive app restarts because they are persisted, not inferred from in-memory timers.

## Lifecycle Rules
- `active`: normal automation is allowed.
- `paused`: the bot must not auto-reply. Only an owner-sent follow-up in the same chat can reactivate it.
- `dead`: the bot must never auto-reply again unless a future explicit reset feature is added.
- `paused -> dead`: if a paused thread receives no owner follow-up for 10 days, it is promoted to `dead`.

## Judge Flow
1. `whatsapp.ts` loads the persisted thread state for the contact.
2. Incoming messages are embedded and recent memory is recalled.
3. `conversation-judge.service.ts` applies hard lifecycle rules first:
   - block `paused`
   - block `dead`
   - expire stale paused threads into `dead`
4. If mood detection is enabled, the judge asks the LLM for:
   - `primaryMood`
   - `moodConfidence`
   - `sessionState`
   - continuity and tone guidance
   - style cues and cliches to avoid
   - whether to auto-reply, draft, or pause
5. If the LLM fails or mood detection is disabled, heuristic fallback logic is used.

## Draft + Pause Behavior
- When the judge marks a thread as uncertain or unresolved, `whatsapp.ts` creates a draft and pauses the thread.
- Draft metadata now stores:
  - `handoverReason`
  - `judgeSummary`
  - `threadStatusAtCreation`
- While paused, new incoming messages can still be logged and buffered, but they do not trigger automated replies.

## Owner Follow-Up Behavior
- Manual owner messages call `threadLifecycleService.recordOwnerOutgoing`.
- If the thread is paused, that owner follow-up reactivates it.
- If the thread is already dead, the owner message is recorded but the thread remains blocked from automation.
- Automated bot replies are suppressed from this owner-follow-up path so they do not accidentally revive paused threads.

## Prompt Assembly
`ai-engine.ts` now builds reply prompts from:
- owner identity mode
- recent thread history
- style profile
- owner reply history
- structured judge output
- persisted lifecycle state

The prompt explicitly forbids canned assistant phrasing, fake empathy boilerplate, and ungrounded slang mirroring.
