# Rebuild the WhatsApp Control Plane

## Summary
- Keep the Electron + React app shell, but replace the current message-processing core instead of patching it further.
- Treat the rebuild as complete only when all current user-visible capabilities are restored on the new core: text replies, drafts, queueing, safe mode, owner takeover, memory, style, multimodal, analytics, contact filtering, knowledge base, and licensing integration.
- Default behavior: any manual owner message cancels pending bot work immediately and keeps that chat silent until a fresh inbound customer message arrives.
- Reason for rebuild: the repo is compile-clean, but the current control plane is concentrated in a 1,075-line [whatsapp.ts](C:\CreativeOS\01_Projects\Code\Personal_Stuff\WhatsAPP autoreply\2025-12-21_JStarReplyBot\src\main\whatsapp.ts) with no real automated coverage around ordering, cancellation, or dedupe.

## Key Changes
- Turn [whatsapp.ts](C:\CreativeOS\01_Projects\Code\Personal_Stuff\WhatsAPP autoreply\2025-12-21_JStarReplyBot\src\main\whatsapp.ts) into a thin WhatsApp adapter that only normalizes `message`, `message_create`, revoke, connect, disconnect, and unread-recovery events.
- Move orchestration into explicit main-process services: intake/dedupe, per-chat workflow controller, planner, delivery, and projections. The workflow controller is the only component allowed to decide whether a reply is still valid.
- Replace ephemeral timers/maps with persisted per-chat runtime state in LowDB: chat mode (`idle|buffering|planning|awaiting_send|manual_lock|paused|dead`), active workflow id, buffered inbound ids, processed-watermark, last owner outbound, last sent auto-reply, and cancellation version.
- Rebuild unread fallback and reconnect recovery around the persisted watermark so the same message cannot be processed twice by live events plus polling.
- Make cancellation deterministic. Owner outbound, revoke, disconnect, or a newer inbound batch must invalidate older workflows before AI generation, before safe-mode delay, before typing simulation, and before send.
- Redefine owner interception as a hard manual lock. Remove the “bot may follow up after owner” behavior; `doubleTextEnabled` should be removed or ignored.
- Convert reply generation into a pure planner contract: input is normalized inbound context plus memory/style/catalog/multimodal/judge data; output is an `OutboundDecision` with `send|draft|silent|handover`, reply mode, split text parts, and reason metadata.
- Rework analytics, logs, drafts, activity feed, memory embedding, and thread lifecycle as projections from workflow events after terminal status is known. Nothing should record “sent” if a workflow was later cancelled.
- Keep the renderer shell in [src/renderer/src](C:\CreativeOS\01_Projects\Code\Personal_Stuff\WhatsAPP autoreply\2025-12-21_JStarReplyBot\src\renderer\src), but update [ipc.ts](C:\CreativeOS\01_Projects\Code\Personal_Stuff\WhatsAPP autoreply\2025-12-21_JStarReplyBot\src\main\ipc.ts) so the UI reads stable runtime state and workflow history instead of engine internals.

## Interfaces
- Add shared types for `InboundEnvelope`, `OwnerEnvelope`, `WorkflowId`, `WorkflowStatus`, `ChatAutomationState`, `ProcessedWatermark`, `PlannerContext`, and `OutboundDecision`.
- Extend queue/activity payloads to include workflow id and terminal statuses `cancelled` and `suppressed` in addition to `sent|failed|drafted`.
- Add a DB migration for runtime state and workflow history while preserving existing settings, drafts, catalog, documents, style profile, and legacy thread data.
- Preserve existing preload/UI contracts where practical; if a contract changes, update main and renderer together and remove the old path rather than running two control planes.

## Test Plan
- Add unit tests for dedupe, buffering, owner manual-lock takeover, cancellation at every pipeline stage, unread fallback replay, reconnect recovery, revoke handling, and draft-vs-auto routing.
- Add planner tests covering judge, memory, style, catalog, and multimodal combinations so feature parity is preserved without allowing duplicate or stale replies.
- Add integration tests with synthetic WhatsApp events that reproduce the failure shown in your transcript: repeated customer follow-up, owner reply before send, polling overlap, and reconnect. Acceptance: one workflow per inbound batch, no stale repeated prompt, and no bot follow-up after an owner message until a new customer turn.
- Run manual verification for smoke/core flows plus feature-parity passes for memory, style learning, multimodal owner/media context, contact filters, analytics, drafts, catalog/RAG, and licensing gating before release.

## Assumptions
- Platform stays Electron, Vite, React, preload, and LowDB; this is a control-plane rebuild, not a stack migration.
- Generated `out/` files are build artifacts only and should be regenerated, not manually maintained.
- “Done” means reliability acceptance and full current feature parity both pass, even if implementation happens subsystem by subsystem internally.
