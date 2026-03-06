# Master Verification Flight Plan

> [!NOTE]
> This plan breaks down the comprehensive `docs/verification/` checklists into manageable phases. We will execute these one by one to ensure nothing is missed without getting overwhelmed.

## Phase 0: Smoke Test (The "Hello World")
**Goal**: Ensure the app opens, connects, and doesn't crash on startup.
- [ ] Application launches successfully
- [ ] No immediate "Red Screen of Death" errors
- [ ] WhatsApp QR code appears (or auto-connects)
- [ ] Dashboard loads with "Ready" status

## Phase 1: Core Connectivity & Basic Replies
**Goal**: Verify the "Bread and Butter" - receiving and replying to messages.
- [ ] **WhatsApp Sync**: Contacts load correctly
- [ ] **Receive Message**: Send a message to the bot from another phone
- [ ] **Basic AI Reply**: Bot replies with a sensible text response
- [ ] **Draft Mode**: Enable Draft Mode -> Verify reply is *generated* but *not sent* automatically

## Phase 2: Settings & Configuration
**Goal**: Ensure user preferences are saved and respected.
*Reference: [settings_test_plan.md](./settings_test_plan.md)*
- [ ] **Edition Switching**: Switch between Personal/Business/Dev
- [ ] **Business Profile**: Update "Tone" and see if it changes reply style
- [ ] **Access Control**: Add a number to **Blacklist** -> Verify NO reply
- [ ] **Access Control**: Add a number to **Whitelist** -> Verify reply allowed

## Phase 3: Advanced Intelligence
**Goal**: Test the "Brain" features (Memory, Mood, Vision).
- [ ] **Conversation Memory**:
    - [ ] Tell bot: "My favorite color is blue"
    - [ ] Clear context/Restart
    - [ ] Ask bot: "What is my favorite color?" -> Verify retrieval
- [ ] **Mood Detection**:
    - [ ] Send ANGRY message -> Check logs/UI for "Negative" moood
    - [ ] Send HAPPY message -> Check logs/UI for "Positive" mood
- [ ] **Multimodal (Vision)**:
    - [ ] Send an image -> Verify bot describes it or replies contextually

## Phase 4: Production Safety
**Goal**: Ensure we don't get banned or leak data.
- [ ] **Rate Limiting**: Spam 5 messages fast -> Verify bot queues them properly (Smart Queue)
- [ ] **Owner Interception**:
    - [ ] You (Owner) send a message -> Verify bot PAUSES replies
- [ ] **"Forget Me"**: Click "Forget Me" -> Verify memory is wiped for that contact

## Execution Log
Use this section to track our current status.

**Current Phase**: [Waiting to Start]
