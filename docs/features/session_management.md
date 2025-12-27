# Session Management

## Overview
Session Management maintains the context of a conversation over time, preventing "context amnesia." It tracks the active topic and handles session timeouts to ensure the bot knows when to continue a previous thread vs. start fresh.

## Architecture
- **Service:** `src/main/services/session-manager.service.ts`
- **Integration:** `src/main/ai-engine.ts`
- **Storage:** Persisted in `db.json` (via `db.ts`)

## Key Components

### 1. Session State
Each contact has an associated session state:
- `currentTopic`: The active subject being discussed (e.g., "Pricing", "Technical Issue").
- `lastInteractionTime`: Timestamp of the last message interchange.

### 2. Topic Tracking
- **Mechanism:** The AI Engine is instructed to append `[TOPIC: <topic_name>]` to its responses.
- **Extraction:** `ai-engine.ts` strips this tag from the final reply and updates the session via `sessionManager.updateSessionTopic`.

### 3. Timeout Logic
- **Duration:** 30 Minutes.
- **Behavior:** If a user replies after 30 minutes of inactivity, the `currentTopic` is cleared, treating it as a fresh start while preserving long-term memory.
- **Method:** `sessionManager.getActiveSession` checks `Date.now() - lastInteractionTime`.

## Data Flow
1. **User Message:** Received by `WhatsAppClient`.
2. **AI Processing:** `generateAIReply` calls `sessionManager.getActiveSession` to inject context.
3. **Prompt Injection:**
   ```typescript
   // ai-engine.ts
   if (session?.currentTopic) {
       sessionBlock = `[ACTIVE TOPIC: ${session.currentTopic}] (Continue this thread)`
   }
   ```
4. **Response Generation:** AI generates reply with `[TOPIC: ...]`.
5. **State Update:** `ai-engine.ts` extracts topic and calls `sessionManager.updateSessionTopic`.

## Future Improvements
- Multi-topic tracking (list vs single string).
- Explicit "End Session" intent detection.
