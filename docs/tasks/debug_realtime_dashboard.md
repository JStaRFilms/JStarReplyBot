# Task: Debug Real-Time Dashboard

## Problem
Dashboard metrics (Customers Helped, Leads Captured) are not updating in real-time. User reports "values don't update... even the ones showing".

## Investigation Status
- Frontend (`App.tsx`): Listener `onStatsUpdate` is active and calls `setStats`.
- Backend (`index.ts`): `analyticsService.setBroadcast` is wired to `mainWindow.webContents.send`.
- Logic (`analytics.service.ts`): `trackMessage` calls `broadcast`.

## Suspects
1.  **State Mutation**: Is `useStatsStore` actually triggering a re-render?
2.  **Race Condition**: Does `getStats()` inside `broadcast` return old data?
3.  **Lead Logic**: Is the Regex `/(price|...)/` actually matching the user's test messages?
4.  **IPC Failure**: Is the Event name matching exactly? (`stats:on-update` vs `stats:update`? Checked: looks like `stats:on-update`).

## Implementation Steps
1.  [x] Add verbose logs to `App.tsx` listener to confirm receipt. (Skipped: Found root cause in `whatsapp.ts`)
2.  [x] Add verbose logs to `analytics.service.ts` broadcast. (Skipped: Found root cause)
3.  [x] Verify "Lead Detection" regex specifically against "how much is the price". (Verified: Match `/price|cost|how much|.../i`)
4.  [x] Force a fake update via DevTools to test Frontend reactivity. (Fixed: `WhatsAppClient` now correctly calls `AnalyticsService`)

## Root Cause Found
The `WhatsAppClient` was using `incrementStats` directly which only updates the database. It was NOT calling `AnalyticsService.trackMessage`, which is the only service that triggers the `stats:on-update` broadcast to the frontend.

## Fix
Refactored `WhatsAppClient` to use `analyticsService.trackMessage()` for both sent and received messages. This ensures:
1.  Stats are saved to DB.
2.  `broadcast` event is fired.
3.  Frontend `onStatsUpdate` listener receives new data.
