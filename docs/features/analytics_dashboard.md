# Real-Time Analytics Dashboard

## Overview
The Analytics Dashboard provides real-time visibility into the bot's performance, estimating ROI through time saved, engagement metrics, and lead detection. It updates instantly as messages are processed.

## Architecture
- **Service:** `src/main/services/analytics.service.ts` (Singleton)
- **Persistence:** `src/main/db.ts` (JSON-based, LowDB)
- **Frontend:** `src/renderer/src/pages/Home.tsx` + `src/renderer/src/store/index.ts`
- **Communication:** IPC Broadcast (`ON_STATS_UPDATE`)

## Key Metrics

### 1. Customers Helped
- **Definition:** Total number of unique contacts interacted with.
- **Logic:** Tracks a set of `uniqueContactIds` in the DB. Increments only when a new ID is encountered.
- **Real-Time:** Updates immediately upon message processing.

### 2. Daily Activity (+X Today)
- **Definition:** Unique contacts helped within the current day (local time).
- **Logic:** Tracks `dailyUniqueContactIds` and resets them if `lastResetDate` !== today.

### 3. Time Saved
- **Definition:** Estimated time the user saved by having the bot reply.
- **Formula:** `(MessageLength * 0.1s) * ComplexityMultiplier / 60`
- **Minimum:** 6 seconds per reply.

### 4. Leads Captured
- **Definition:** Potential sales opportunities detected in conversation.
- **Logic:** Heuristic keyword matching (Regex) on **INCOMING and OUTGOING** messages.
- **Keywords:** `price`, `cost`, `how much`, `buy`, `interested`, `purchase`
- **Note:** This tracks both user interest (Incoming) and bot/owner sales engagement (Outgoing).

## Data Flow
```mermaid
flowchart LR
    A[WhatsAppClient] -->|Message Sent| B[AnalyticsService.trackMessage]
    B -->|Calculate Metrics| C[DB Persistance]
    C -->|Update JSON| D[db.json]
    B -->|Broadcast Update| E[IPC Main]
    E -->|ON_STATS_UPDATE| F[Renderer (App.tsx)]
    F -->|Set Store| G[Zustand useStatsStore]
    G -->|Re-render| H[Home Dashboard]
```

## Technical Implementation

### Broadcast Pattern
Unlike standard Request/Response IPC, Analytics uses a **Broadcast Pattern**. The Main process pushes updates without a specific request.

**Main Process (`src/main/index.ts`):**
```typescript
analyticsService.setBroadcast((channel, data) => {
    mainWindow.webContents.send(channel, data)
})
```

**Renderer (`src/renderer/src/App.tsx`):**
```typescript
window.electron.onStatsUpdate((stats) => {
    setStats(stats)
})
```

## Configuration
| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `personalAnalytics.enabled` | boolean | `true` | Master switch for tracking |
| `personalAnalytics.showDailyStats` | boolean | `true` | Toggle for daily counters |
