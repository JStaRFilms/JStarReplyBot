"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const dotenv = require("dotenv");
const path$1 = require("path");
const electron = require("electron");
require("node:fs");
const promises = require("node:fs/promises");
const path = require("node:path");
const node_url = require("node:url");
const zod = require("zod");
const uuid = require("uuid");
const promises$1 = require("fs/promises");
const fs = require("fs");
const generativeAi = require("@google/generative-ai");
const whatsappWeb_js = require("whatsapp-web.js");
const qrcode = require("qrcode");
const google$2 = require("@ai-sdk/google");
const groq$1 = require("@ai-sdk/groq");
const ai = require("ai");
function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: "Module" } });
  if (e) {
    for (const k in e) {
      if (k !== "default") {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return Object.freeze(n);
}
const qrcode__namespace = /* @__PURE__ */ _interopNamespaceDefault(qrcode);
const is = {
  dev: !electron.app.isPackaged
};
const platform = {
  isWindows: process.platform === "win32",
  isMacOS: process.platform === "darwin",
  isLinux: process.platform === "linux"
};
const electronApp = {
  setAppUserModelId(id) {
    if (platform.isWindows)
      electron.app.setAppUserModelId(is.dev ? process.execPath : id);
  },
  setAutoLaunch(auto) {
    if (platform.isLinux)
      return false;
    const isOpenAtLogin = () => {
      return electron.app.getLoginItemSettings().openAtLogin;
    };
    if (isOpenAtLogin() !== auto) {
      electron.app.setLoginItemSettings({
        openAtLogin: auto,
        path: process.execPath
      });
      return isOpenAtLogin() === auto;
    } else {
      return true;
    }
  },
  skipProxy() {
    return electron.session.defaultSession.setProxy({ mode: "direct" });
  }
};
const optimizer = {
  watchWindowShortcuts(window2, shortcutOptions) {
    if (!window2)
      return;
    const { webContents } = window2;
    const { escToCloseWindow = false, zoom = false } = shortcutOptions || {};
    webContents.on("before-input-event", (event, input) => {
      if (input.type === "keyDown") {
        if (!is.dev) {
          if (input.code === "KeyR" && (input.control || input.meta))
            event.preventDefault();
        } else {
          if (input.code === "F12") {
            if (webContents.isDevToolsOpened()) {
              webContents.closeDevTools();
            } else {
              webContents.openDevTools({ mode: "undocked" });
              console.log("Open dev tool...");
            }
          }
        }
        if (escToCloseWindow) {
          if (input.code === "Escape" && input.key !== "Process") {
            window2.close();
            event.preventDefault();
          }
        }
        if (!zoom) {
          if (input.code === "Minus" && (input.control || input.meta))
            event.preventDefault();
          if (input.code === "Equal" && input.shift && (input.control || input.meta))
            event.preventDefault();
        }
      }
    });
  },
  registerFramelessWindowIpc() {
    electron.ipcMain.on("win:invoke", (event, action) => {
      const win = electron.BrowserWindow.fromWebContents(event.sender);
      if (win) {
        if (action === "show") {
          win.show();
        } else if (action === "showInactive") {
          win.showInactive();
        } else if (action === "min") {
          win.minimize();
        } else if (action === "max") {
          const isMaximized = win.isMaximized();
          if (isMaximized) {
            win.unmaximize();
          } else {
            win.maximize();
          }
        } else if (action === "close") {
          win.close();
        }
      }
    });
  }
};
function checkArgs(adapter, defaultData2) {
  if (adapter === void 0)
    throw new Error("lowdb: missing adapter");
  if (defaultData2 === void 0)
    throw new Error("lowdb: missing default data");
}
class Low {
  adapter;
  data;
  constructor(adapter, defaultData2) {
    checkArgs(adapter, defaultData2);
    this.adapter = adapter;
    this.data = defaultData2;
  }
  async read() {
    const data = await this.adapter.read();
    if (data)
      this.data = data;
  }
  async write() {
    if (this.data)
      await this.adapter.write(this.data);
  }
  async update(fn) {
    fn(this.data);
    await this.write();
  }
}
function getTempFilename(file) {
  const f = file instanceof URL ? node_url.fileURLToPath(file) : file.toString();
  return path.join(path.dirname(f), `.${path.basename(f)}.tmp`);
}
async function retryAsyncOperation(fn, maxRetries, delayMs) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else {
        throw error;
      }
    }
  }
}
class Writer {
  #filename;
  #tempFilename;
  #locked = false;
  #prev = null;
  #next = null;
  #nextPromise = null;
  #nextData = null;
  // File is locked, add data for later
  #add(data) {
    this.#nextData = data;
    this.#nextPromise ||= new Promise((resolve, reject) => {
      this.#next = [resolve, reject];
    });
    return new Promise((resolve, reject) => {
      this.#nextPromise?.then(resolve).catch(reject);
    });
  }
  // File isn't locked, write data
  async #write(data) {
    this.#locked = true;
    try {
      await promises.writeFile(this.#tempFilename, data, "utf-8");
      await retryAsyncOperation(async () => {
        await promises.rename(this.#tempFilename, this.#filename);
      }, 10, 100);
      this.#prev?.[0]();
    } catch (err) {
      if (err instanceof Error) {
        this.#prev?.[1](err);
      }
      throw err;
    } finally {
      this.#locked = false;
      this.#prev = this.#next;
      this.#next = this.#nextPromise = null;
      if (this.#nextData !== null) {
        const nextData = this.#nextData;
        this.#nextData = null;
        await this.write(nextData);
      }
    }
  }
  constructor(filename) {
    this.#filename = filename;
    this.#tempFilename = getTempFilename(filename);
  }
  async write(data) {
    return this.#locked ? this.#add(data) : this.#write(data);
  }
}
class TextFile {
  #filename;
  #writer;
  constructor(filename) {
    this.#filename = filename;
    this.#writer = new Writer(filename);
  }
  async read() {
    let data;
    try {
      data = await promises.readFile(this.#filename, "utf-8");
    } catch (e) {
      if (e.code === "ENOENT") {
        return null;
      }
      throw e;
    }
    return data;
  }
  write(str) {
    return this.#writer.write(str);
  }
}
class DataFile {
  #adapter;
  #parse;
  #stringify;
  constructor(filename, { parse, stringify }) {
    this.#adapter = new TextFile(filename);
    this.#parse = parse;
    this.#stringify = stringify;
  }
  async read() {
    const data = await this.#adapter.read();
    if (data === null) {
      return null;
    } else {
      return this.#parse(data);
    }
  }
  write(obj) {
    return this.#adapter.write(this.#stringify(obj));
  }
}
class JSONFile extends DataFile {
  constructor(filename) {
    super(filename, {
      parse: JSON.parse,
      stringify: (data) => JSON.stringify(data, null, 2)
    });
  }
}
const SettingsSchema = zod.z.object({
  draftMode: zod.z.boolean().default(true),
  replyToUnreadBacklog: zod.z.boolean().default(false),
  ignoreGroups: zod.z.boolean().default(true),
  ignoreStatuses: zod.z.boolean().default(true),
  unsavedContactsOnly: zod.z.boolean().default(false),
  humanHandoverEnabled: zod.z.boolean().default(true),
  safeModeEnabled: zod.z.boolean().default(true),
  minDelay: zod.z.number().min(3).max(30).default(5),
  maxDelay: zod.z.number().min(5).max(60).default(15),
  // Identity & Persona
  identity: zod.z.object({
    mode: zod.z.enum(["me", "assistant"]).default("assistant"),
    customInstructions: zod.z.string().default("")
  }).default({}),
  // Legacy (Deprecated in favor of identity.customInstructions)
  systemPrompt: zod.z.string().default(""),
  licenseKey: zod.z.string().optional(),
  blacklist: zod.z.array(zod.z.string()).default([]),
  whitelist: zod.z.array(zod.z.string()).default([]),
  businessProfile: zod.z.object({
    name: zod.z.string().default(""),
    industry: zod.z.string().default(""),
    targetAudience: zod.z.string().default(""),
    tone: zod.z.enum(["professional", "friendly", "enthusiastic", "formal"]).default("professional"),
    description: zod.z.string().default("")
  }).default({}),
  botName: zod.z.string().default("JStar"),
  currency: zod.z.string().default("₦"),
  licenseStatus: zod.z.enum(["active", "expired", "invalid", "trial"]).default("trial"),
  licensePlan: zod.z.string().default("free"),
  // New Features
  voiceEnabled: zod.z.boolean().default(false),
  visionEnabled: zod.z.boolean().default(false),
  // Personas (Legacy - to be removed)
  personas: zod.z.array(zod.z.object({
    id: zod.z.string(),
    name: zod.z.string(),
    description: zod.z.string(),
    systemPrompt: zod.z.string(),
    tone: zod.z.enum(["professional", "friendly", "enthusiastic", "formal", "custom"])
  })).default([]),
  activePersonaId: zod.z.string().optional(),
  // Conversation Memory (Per-Contact Vector Storage)
  conversationMemory: zod.z.object({
    enabled: zod.z.boolean().default(true),
    maxMessagesPerContact: zod.z.number().default(500),
    ttlDays: zod.z.number().default(30)
    // 0 = infinite
  }).default({}),
  ownerIntercept: zod.z.object({
    enabled: zod.z.boolean().default(true),
    pauseDurationMs: zod.z.number().default(15e3),
    // Extra pause when owner types (15s)
    doubleTextEnabled: zod.z.boolean().default(true)
    // Allow bot to follow up after owner
  }).default({}),
  // Application Edition (Personal vs Business)
  edition: zod.z.enum(["personal", "business", "dev"]).default("personal"),
  // Personal Edition Features
  personalNotes: zod.z.array(zod.z.object({
    id: zod.z.string(),
    title: zod.z.string(),
    content: zod.z.string(),
    category: zod.z.string().optional(),
    createdAt: zod.z.number(),
    updatedAt: zod.z.number()
  })).default([]),
  contactCategories: zod.z.array(zod.z.object({
    id: zod.z.string(),
    name: zod.z.string(),
    description: zod.z.string().optional(),
    color: zod.z.string().default("#3b82f6")
  })).default([]),
  moodDetection: zod.z.object({
    enabled: zod.z.boolean().default(true),
    sensitivity: zod.z.enum(["low", "medium", "high"]).default("medium")
  }).default({}),
  personalAnalytics: zod.z.object({
    enabled: zod.z.boolean().default(true),
    showDailyStats: zod.z.boolean().default(true),
    showWeeklyStats: zod.z.boolean().default(true),
    showMonthlyStats: zod.z.boolean().default(true)
  }).default({}),
  // Contact Management System
  contacts: zod.z.array(zod.z.object({
    id: zod.z.string(),
    name: zod.z.string(),
    number: zod.z.string(),
    isSaved: zod.z.boolean().default(false),
    categories: zod.z.array(zod.z.string()).default([]),
    personalNotes: zod.z.array(zod.z.string()).default([]),
    lastContacted: zod.z.number().optional(),
    createdAt: zod.z.number(),
    updatedAt: zod.z.number().optional()
  })).default([]),
  contactNotes: zod.z.array(zod.z.object({
    id: zod.z.string(),
    contactId: zod.z.string(),
    title: zod.z.string(),
    content: zod.z.string(),
    createdAt: zod.z.number(),
    updatedAt: zod.z.number()
  })).default([]),
  lastContactSync: zod.z.number().optional()
});
const IPC_CHANNELS = {
  // Bot control
  START_BOT: "bot:start",
  STOP_BOT: "bot:stop",
  GET_STATUS: "bot:status",
  // QR Auth
  GET_QR: "auth:get-qr",
  ON_QR: "auth:on-qr",
  ON_AUTHENTICATED: "auth:on-authenticated",
  ON_READY: "auth:on-ready",
  ON_DISCONNECTED: "auth:on-disconnected",
  // Settings
  GET_SETTINGS: "settings:get",
  SAVE_SETTINGS: "settings:save",
  // Knowledge Base
  UPLOAD_DOCUMENT: "kb:upload",
  DELETE_DOCUMENT: "kb:delete",
  GET_DOCUMENTS: "kb:get-all",
  REINDEX_DOCUMENT: "kb:reindex",
  // Drafts
  GET_DRAFTS: "drafts:get-all",
  SEND_DRAFT: "drafts:send",
  DISCARD_DRAFT: "drafts:discard",
  EDIT_DRAFT: "drafts:edit",
  ON_NEW_DRAFT: "drafts:on-new",
  // License
  VALIDATE_LICENSE: "license:validate",
  GET_LICENSE_STATUS: "license:status",
  // Logs
  ON_LOG: "logs:on-log",
  GET_LOGS: "logs:get-all",
  EXPORT_LOGS: "logs:export",
  // Stats
  GET_STATS: "stats:get",
  ON_STATS_UPDATE: "stats:on-update",
  // Activity
  ON_ACTIVITY: "activity:on-new",
  // Catalog
  GET_CATALOG: "catalog:get-all",
  ADD_PRODUCT: "catalog:add",
  UPDATE_PRODUCT: "catalog:update",
  DELETE_PRODUCT: "catalog:delete",
  // System
  SEED_DB: "system:seed-db",
  // Smart Queue
  ON_QUEUE_UPDATE: "queue:on-update",
  // Active buffers list changed
  ON_QUEUE_PROCESSED: "queue:on-processed",
  // A batch was successfully aggregated
  // Style Profile
  GET_STYLE_PROFILE: "style:get",
  UPDATE_STYLE_PROFILE: "style:update",
  DELETE_STYLE_ITEM: "style:delete-item",
  // Conversation Memory
  FORGET_CONTACT: "memory:forget-contact",
  PRUNE_MEMORY: "memory:prune",
  EXPORT_MEMORY: "memory:export",
  // Contact Management
  GET_CONTACTS: "contacts:get-all",
  ADD_CONTACT: "contacts:add",
  UPDATE_CONTACT: "contacts:update",
  DELETE_CONTACT: "contacts:delete",
  ASSIGN_CONTACT_CATEGORIES: "contacts:assign-categories",
  SEARCH_CONTACTS: "contacts:search",
  IMPORT_CONTACTS: "contacts:import",
  EXPORT_CONTACTS: "contacts:export",
  // Contact Notes
  GET_CONTACT_NOTES: "contact-notes:get-all",
  ADD_CONTACT_NOTE: "contact-notes:add",
  UPDATE_CONTACT_NOTE: "contact-notes:update",
  DELETE_CONTACT_NOTE: "contact-notes:delete",
  GET_CONTACT_NOTES_BY_CONTACT: "contact-notes:get-by-contact"
};
const SEED_PROFILE = {
  name: "James's Bistro & Motors",
  industry: "Hybrid Hospitality & Automotive",
  targetAudience: "Hungry drivers and people who need a ride to dinner",
  tone: "friendly",
  description: "We solve two problems: Empty stomachs and walking. Get a delicious meal while you wait for your paperwork. The only place where you can buy a Benz and a bowl of Pepper Soup at the same time."
};
const SEED_CATALOG = [
  // === FOOD ===
  {
    name: "Smoky Jollof Rice (Basmati)",
    description: "Party style jollof rice with fried plantain and peppered turkey. The smoke will wake your ancestors.",
    price: 4500,
    inStock: true,
    tags: ["food", "rice", "lunch"]
  },
  {
    name: "Eba & Egusi Soup (Assorted)",
    description: "Yellow garri with rich egusi soup containing shaki, beef, and dry fish. Finger licking goodness.",
    price: 3500,
    inStock: true,
    tags: ["food", "swallow", "local"]
  },
  {
    name: "Asun (Spicy Goat Meat)",
    description: "Peppered goat meat chopped into bite-sized pieces. Warning: Very spicy.",
    price: 5e3,
    inStock: true,
    tags: ["food", "sides", "spicy"]
  },
  {
    name: "CWAY Water Dispenser refill",
    description: "19L Refill bottle. Cold water for the hot weather.",
    price: 1500,
    inStock: true,
    tags: ["drinks", "water"]
  },
  // === CARS ===
  {
    name: "Toyota Corolla 2010 (Bank Manager Spec)",
    description: "Clean title, Lagos cleared. Ice cold AC, nothing to fix. Buy and drive.",
    price: 45e5,
    inStock: true,
    tags: ["cars", "sedan", "toyota"]
  },
  {
    name: "Lexus RX350 2017 (Full Option)",
    description: "Panoramic roof, leather seats, reverse camera. Low mileage. Tokunbo standard.",
    price: 28e6,
    inStock: true,
    tags: ["cars", "suv", "luxury"]
  },
  {
    name: "Mercedes Benz C300 2016",
    description: "Foreign used, accident free. Black on black interior. Pop and bang kit included (optional).",
    price: 22e6,
    inStock: false,
    tags: ["cars", "sedan", "luxury"]
  }
];
function generateSeedData() {
  const catalog = SEED_CATALOG.map((item) => ({
    ...item,
    id: uuid.v4(),
    createdAt: Date.now(),
    updatedAt: Date.now()
  }));
  return {
    catalog,
    profile: SEED_PROFILE,
    settings: {
      botName: "JStar",
      currency: "₦"
    }
  };
}
function normalizeApprovalItem(draft) {
  return {
    ...draft,
    status: draft.status || "draft",
    proposedReply: draft.proposedReply || "",
    sentiment: draft.sentiment || "medium"
  };
}
function createDefaultThreadState(contactId) {
  return {
    contactId,
    status: "active",
    rollingMoodTrend: "unknown",
    lastSessionState: "continuing"
  };
}
function normalizeThreadState(contactId, state) {
  const base = createDefaultThreadState(contactId);
  const status = state?.status || base.status;
  return {
    ...base,
    ...state,
    contactId,
    status,
    rollingMoodTrend: state?.rollingMoodTrend || base.rollingMoodTrend,
    lastSessionState: state?.lastSessionState || (status === "paused" ? "paused" : status === "dead" ? "dead" : base.lastSessionState)
  };
}
function migrateThreadStates(rawData) {
  const migratedSessions = Object.fromEntries(
    Object.entries(rawData.sessions || {}).map(([contactId, session]) => [
      contactId,
      normalizeThreadState(contactId, {
        status: "active",
        lastIncomingAt: session.lastInteractionTime,
        lastJudgeSummary: session.currentTopic ? `Migrated legacy topic: ${session.currentTopic}` : "Migrated from legacy session state"
      })
    ])
  );
  const normalizedThreadStates = Object.fromEntries(
    Object.entries(rawData.threadStates || {}).map(([contactId, threadState]) => [
      contactId,
      normalizeThreadState(contactId, threadState)
    ])
  );
  return {
    ...migratedSessions,
    ...normalizedThreadStates
  };
}
function normalizeStats(stats) {
  const uniqueContactIds = Array.from(new Set(stats?.uniqueContactIds || []));
  const dailyUniqueContactIds = Array.from(new Set(stats?.dailyUniqueContactIds || []));
  return {
    ...defaultData.stats,
    ...stats,
    uniqueContactIds,
    dailyUniqueContactIds,
    customersHelped: Math.max(stats?.customersHelped || 0, uniqueContactIds.length),
    lastResetDate: stats?.lastResetDate || defaultData.stats.lastResetDate
  };
}
function normalizeStyleOverrides(styleOverrides) {
  if (!styleOverrides) {
    return {};
  }
  return {
    ...styleOverrides,
    vocabulary: styleOverrides.vocabulary || [],
    bannedPhrases: styleOverrides.bannedPhrases || [],
    sampleMessages: styleOverrides.sampleMessages || [],
    patterns: styleOverrides.patterns ? {
      ...defaultData.styleProfile.global.patterns,
      ...styleOverrides.patterns
    } : void 0
  };
}
function normalizeStyleProfile(styleProfile) {
  const perChat = Object.fromEntries(
    Object.entries(styleProfile?.perChat || {}).map(([contactId, profile]) => [
      contactId,
      {
        relationship: profile.relationship,
        styleOverrides: normalizeStyleOverrides(profile.styleOverrides),
        sampleMessages: profile.sampleMessages || []
      }
    ])
  );
  return {
    global: {
      ...defaultData.styleProfile.global,
      ...styleProfile?.global || {},
      vocabulary: styleProfile?.global?.vocabulary || [],
      bannedPhrases: styleProfile?.global?.bannedPhrases || [],
      sampleMessages: styleProfile?.global?.sampleMessages || [],
      patterns: {
        ...defaultData.styleProfile.global.patterns,
        ...styleProfile?.global?.patterns || {}
      }
    },
    perChat
  };
}
const defaultData = {
  settings: SettingsSchema.parse({}),
  stats: {
    messagesSent: 0,
    timeSavedMinutes: 0,
    leadsCaptured: 0,
    customersHelped: 0,
    uniqueContactIds: [],
    lastResetDate: (/* @__PURE__ */ new Date()).toISOString().split("T")[0] ?? "",
    dailyUniqueContactIds: []
  },
  documents: [],
  catalog: [],
  drafts: [],
  messageContexts: {},
  threadStates: {},
  styleProfile: {
    global: {
      vocabulary: [],
      bannedPhrases: [],
      patterns: {
        emojiUsage: "moderate",
        sentenceStyle: "medium",
        endsWithPeriod: false
      },
      sampleMessages: []
    },
    perChat: {}
  }
};
let db$2 = null;
async function initDatabase() {
  const userDataPath = electron.app.getPath("userData");
  const dbPath = path$1.join(userDataPath, "db.json");
  const adapter = new JSONFile(dbPath);
  db$2 = new Low(adapter, defaultData);
  await db$2.read();
  const rawData = db$2.data || defaultData;
  db$2.data = {
    settings: SettingsSchema.parse(rawData.settings || {}),
    stats: normalizeStats(rawData.stats),
    documents: rawData.documents || [],
    catalog: rawData.catalog || [],
    drafts: (rawData.drafts || []).map(normalizeApprovalItem),
    messageContexts: rawData.messageContexts || {},
    threadStates: migrateThreadStates(rawData),
    styleProfile: normalizeStyleProfile(rawData.styleProfile)
  };
  await db$2.write();
}
function getDb() {
  if (!db$2) throw new Error("Database not initialized");
  return db$2;
}
async function getSettings() {
  const db2 = getDb();
  await db2.read();
  return db2.data.settings;
}
async function saveSettings(settings) {
  const db2 = getDb();
  await db2.read();
  const merged = { ...db2.data.settings, ...settings };
  const validated = SettingsSchema.parse(merged);
  db2.data.settings = validated;
  await db2.write();
  return db2.data.settings;
}
async function getStats() {
  const db2 = getDb();
  await db2.read();
  return db2.data.stats;
}
async function incrementStats(updates) {
  const db2 = getDb();
  await db2.read();
  if (updates.messagesSent) {
    db2.data.stats.messagesSent += updates.messagesSent;
  }
  if (updates.timeSavedMinutes) {
    db2.data.stats.timeSavedMinutes += updates.timeSavedMinutes;
  }
  if (updates.leadsCaptured) {
    db2.data.stats.leadsCaptured += updates.leadsCaptured;
  }
  await db2.write();
  return db2.data.stats;
}
async function trackInteraction(contactId) {
  const db2 = getDb();
  await db2.read();
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0] ?? "";
  let isNew = false;
  let isNewToday = false;
  if (!db2.data.stats.uniqueContactIds.includes(contactId)) {
    db2.data.stats.uniqueContactIds.push(contactId);
    db2.data.stats.customersHelped += 1;
    isNew = true;
  }
  if (db2.data.stats.lastResetDate !== today) {
    db2.data.stats.lastResetDate = today;
    db2.data.stats.dailyUniqueContactIds = [contactId];
    isNewToday = true;
  } else if (!db2.data.stats.dailyUniqueContactIds.includes(contactId)) {
    db2.data.stats.dailyUniqueContactIds.push(contactId);
    isNewToday = true;
  }
  await db2.write();
  return { isNew, isNewToday };
}
async function saveStats(updates) {
  const db2 = getDb();
  await db2.read();
  db2.data.stats = { ...db2.data.stats, ...updates };
  await db2.write();
  return db2.data.stats;
}
async function getDocuments() {
  const db2 = getDb();
  await db2.read();
  return db2.data.documents;
}
async function addDocument(doc) {
  const db2 = getDb();
  await db2.read();
  db2.data.documents.push(doc);
  await db2.write();
}
async function removeDocument(id) {
  const db2 = getDb();
  await db2.read();
  db2.data.documents = db2.data.documents.filter((d) => d.id !== id);
  await db2.write();
}
async function getDrafts() {
  const db2 = getDb();
  await db2.read();
  return (db2.data.drafts || []).map(normalizeApprovalItem);
}
async function addDraft(draft) {
  const db2 = getDb();
  await db2.read();
  db2.data.drafts.push(normalizeApprovalItem(draft));
  await db2.write();
}
async function removeDraft(id) {
  const db2 = getDb();
  await db2.read();
  db2.data.drafts = db2.data.drafts.filter((d) => d.id !== id);
  await db2.write();
}
async function updateDraft(id, updates) {
  const db2 = getDb();
  await db2.read();
  const idx = db2.data.drafts.findIndex((d) => d.id === id);
  if (idx !== -1) {
    db2.data.drafts[idx] = normalizeApprovalItem({ ...db2.data.drafts[idx], ...updates });
    await db2.write();
  }
}
async function getCatalog() {
  const db2 = getDb();
  await db2.read();
  return db2.data.catalog || [];
}
async function addCatalogItem(item) {
  const db2 = getDb();
  await db2.read();
  if (!db2.data.catalog) db2.data.catalog = [];
  db2.data.catalog.push(item);
  await db2.write();
}
async function updateCatalogItem(id, updates) {
  const db2 = getDb();
  await db2.read();
  if (!db2.data.catalog) return;
  const idx = db2.data.catalog.findIndex((i) => i.id === id);
  if (idx !== -1) {
    db2.data.catalog[idx] = { ...db2.data.catalog[idx], ...updates };
    await db2.write();
  }
}
async function deleteCatalogItem$1(id) {
  const db2 = getDb();
  await db2.read();
  if (!db2.data.catalog) return;
  db2.data.catalog = db2.data.catalog.filter((i) => i.id !== id);
  await db2.write();
}
async function seedDatabase() {
  const db2 = getDb();
  await db2.read();
  const { catalog, profile, settings } = generateSeedData();
  db2.data.catalog = catalog;
  db2.data.settings = {
    ...db2.data.settings,
    ...settings,
    // Apply botName and currency
    businessProfile: {
      ...db2.data.settings.businessProfile,
      ...profile
    }
  };
  await db2.write();
}
async function saveMessageContext(messageId, description) {
  const db2 = getDb();
  await db2.read();
  if (!db2.data.messageContexts) db2.data.messageContexts = {};
  db2.data.messageContexts[messageId] = description;
  await db2.write();
}
async function getMessageContext(messageId) {
  const db2 = getDb();
  await db2.read();
  return db2.data.messageContexts?.[messageId];
}
async function getStyleProfile() {
  const db2 = getDb();
  await db2.read();
  return db2.data.styleProfile;
}
async function saveStyleProfile(profile) {
  const db2 = getDb();
  await db2.read();
  db2.data.styleProfile = { ...db2.data.styleProfile, ...profile };
  await db2.write();
  return db2.data.styleProfile;
}
async function getThreadState(contactId) {
  const db2 = getDb();
  await db2.read();
  return db2.data.threadStates?.[contactId] || null;
}
async function updateThreadState(contactId, updates) {
  const db2 = getDb();
  await db2.read();
  if (!db2.data.threadStates) db2.data.threadStates = {};
  const existing = db2.data.threadStates[contactId] || {
    contactId,
    status: "active",
    rollingMoodTrend: "unknown",
    lastSessionState: "fresh_day"
  };
  const updated = { ...existing, ...updates, contactId };
  db2.data.threadStates[contactId] = updated;
  await db2.write();
  return updated;
}
const db$3 = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  addCatalogItem,
  addDocument,
  addDraft,
  deleteCatalogItem: deleteCatalogItem$1,
  getCatalog,
  getDb,
  getDocuments,
  getDrafts,
  getMessageContext,
  getSettings,
  getStats,
  getStyleProfile,
  getThreadState,
  incrementStats,
  initDatabase,
  removeDocument,
  removeDraft,
  saveMessageContext,
  saveSettings,
  saveStats,
  saveStyleProfile,
  seedDatabase,
  trackInteraction,
  updateCatalogItem,
  updateDraft,
  updateThreadState
}, Symbol.toStringTag, { value: "Module" }));
const logs = [];
const MAX_LOGS = 1e3;
function log(level, message) {
  const entry = {
    timestamp: Date.now(),
    level,
    message
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) {
    logs.shift();
  }
  const prefix = `[${new Date(entry.timestamp).toLocaleTimeString()}] ${level}`;
  console.log(`${prefix}: ${message}`);
  const windows = electron.BrowserWindow.getAllWindows();
  windows.forEach((win) => {
    win.webContents.send(IPC_CHANNELS.ON_LOG, entry);
  });
}
function getLogs() {
  return [...logs];
}
function exportLogs() {
  return logs.map((entry) => {
    const time = new Date(entry.timestamp).toISOString();
    return `[${time}] ${entry.level}: ${entry.message}`;
  }).join("\n");
}
const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
let genAI = null;
function getGenAI() {
  if (!genAI) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
    if (!apiKey) {
      throw new Error("Gemini API key is required. Set GEMINI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY in .env.local");
    }
    genAI = new generativeAi.GoogleGenerativeAI(apiKey);
  }
  return genAI;
}
function isMissingModelError(error) {
  const message = String(error).toLowerCase();
  return message.includes("404") || message.includes("not found") || message.includes("is not supported");
}
function getDefaultEmbeddingModel() {
  return process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
}
async function embedWithGemini(text) {
  const configuredModel = getDefaultEmbeddingModel();
  const candidateModels = Array.from(/* @__PURE__ */ new Set([configuredModel, DEFAULT_EMBEDDING_MODEL]));
  let lastError = null;
  for (const modelName of candidateModels) {
    try {
      const model = getGenAI().getGenerativeModel({ model: modelName });
      const result = await model.embedContent(text);
      if (modelName !== configuredModel) {
        log("WARN", `[Embeddings] Falling back from ${configuredModel} to ${modelName}`);
      }
      return result.embedding.values;
    } catch (error) {
      lastError = error;
      if (!isMissingModelError(error) || modelName === candidateModels[candidateModels.length - 1]) {
        throw error;
      }
      log("WARN", `[Embeddings] Model ${modelName} unavailable, trying ${DEFAULT_EMBEDDING_MODEL}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
let lancedb$1 = null;
let db$1 = null;
let table = null;
async function initLanceDB() {
  if (db$1) return;
  try {
    lancedb$1 = await import("@lancedb/lancedb");
    const userDataPath = electron.app.getPath("userData");
    const vectorsPath = path$1.join(userDataPath, "vectors");
    db$1 = await lancedb$1.connect(vectorsPath);
    try {
      table = await db$1.openTable("knowledge");
    } catch {
      log("INFO", "Knowledge table will be created on first document");
    }
    log("INFO", "LanceDB initialized");
  } catch (error) {
    log("ERROR", `Failed to initialize LanceDB: ${error}`);
  }
}
async function getEmbedding$1(text) {
  if (!text || text.trim().length === 0) {
    log("WARN", "Skipping embedding for empty text");
    return [];
  }
  const { getSettings: getSettings2 } = await Promise.resolve().then(() => db$3);
  const settings = await getSettings2();
  if (settings.licenseStatus === "active" && settings.licenseKey) {
    try {
      const baseUrl = process.env.GATEKEEPER_URL || "http://127.0.0.1:3000/api";
      const cleanBase = baseUrl.replace(/\/chat$/, "");
      const GATEKEEPER_EMBED_URL = `${cleanBase}/embed`;
      const response = await fetch(GATEKEEPER_EMBED_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${settings.licenseKey}`
        },
        body: JSON.stringify({ value: text })
      });
      if (response.ok) {
        const data = await response.json();
        return data.embedding;
      }
      log("WARN", `Gatekeeper embed failed (${response.status}), falling back to local key`);
    } catch (error) {
      log("ERROR", `Gatekeeper embed error: ${error}`);
    }
  }
  try {
    return await embedWithGemini(text);
  } catch (error) {
    log("ERROR", `Local Gemini embed error: ${error}`);
    return [];
  }
}
function chunkText(text, chunkSize = 500, overlap = 50) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + chunkSize, text.length);
    chunks.push(text.slice(start, end));
    start = end - overlap;
    if (start < 0) start = 0;
    if (end === text.length) break;
  }
  return chunks;
}
async function indexDocument(filePath, fileName, fileType) {
  await initLanceDB();
  try {
    log("INFO", `Indexing document: ${fileName}`);
    let content;
    if (fileType === "pdf") {
      const pdfParse = await import("pdf-parse");
      const buffer = await promises$1.readFile(filePath);
      const pdf = await pdfParse.default(buffer);
      content = pdf.text;
    } else {
      content = await promises$1.readFile(filePath, "utf-8");
    }
    const chunks = chunkText(content);
    log("INFO", `Split into ${chunks.length} chunks`);
    const documentId = `doc_${Date.now()}`;
    const records = [];
    for (let i = 0; i < chunks.length; i++) {
      const chunkText2 = chunks[i];
      if (!chunkText2) continue;
      const vector = await getEmbedding$1(chunkText2);
      records.push({
        id: `${documentId}_chunk_${i}`,
        text: chunkText2,
        vector,
        documentId
      });
      if (i < chunks.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    if (!table && db$1) {
      table = await db$1.createTable("knowledge", records);
    } else if (table) {
      await table.add(records);
    }
    const doc = {
      id: documentId,
      name: fileName,
      type: fileType,
      sizeBytes: content.length,
      vectorCount: chunks.length,
      indexedAt: Date.now(),
      filePath
      // Store for reindexing
    };
    await addDocument(doc);
    log("INFO", `Document indexed: ${fileName} (${chunks.length} vectors)`);
    return doc;
  } catch (error) {
    log("ERROR", `Failed to index document: ${error}`);
    return null;
  }
}
async function indexCatalogItem(item) {
  await initLanceDB();
  try {
    log("INFO", `Indexing product: ${item.name}`);
    const text = `Product: ${item.name}
Price: $${item.price}
Description: ${item.description}
Tags: ${item.tags.join(", ")}
${item.inStock ? "In Stock" : "Out of Stock"}`;
    const embedding = await getEmbedding$1(text);
    const record = {
      id: `prod_${item.id}`,
      text,
      vector: embedding,
      documentId: `prod_${item.id}`
      // Reuse documentId field for product ID
    };
    if (!table && db$1) {
      table = await db$1.createTable("knowledge", [record]);
    } else if (table) {
      await deleteCatalogItem(item.id);
      await table.add([record]);
    }
    log("INFO", `Product indexed: ${item.name}`);
    return true;
  } catch (error) {
    log("ERROR", `Failed to index product: ${error}`);
    return false;
  }
}
async function deleteCatalogItem(id) {
  await initLanceDB();
  if (!table) return false;
  try {
    await table.delete(`"documentId" = 'prod_${id}'`);
    return true;
  } catch (error) {
    log("ERROR", `Failed to delete product vectors: ${error}`);
    return false;
  }
}
async function deleteDocument(documentId) {
  await initLanceDB();
  try {
    if (table) {
      await table.delete(`"documentId" = '${documentId}'`);
    }
    await removeDocument(documentId);
    log("INFO", `Document deleted: ${documentId}`);
    return true;
  } catch (error) {
    log("ERROR", `Failed to delete document: ${error}`);
    return false;
  }
}
async function retrieveContext(query, topK = 3) {
  await initLanceDB();
  if (!table) {
    return [];
  }
  try {
    const queryVector = await getEmbedding$1(query);
    if (queryVector.length === 0) {
      return [];
    }
    const results = await table.vectorSearch(queryVector).limit(topK).toArray();
    return results.map((r) => r.text);
  } catch (error) {
    log("ERROR", `Failed to retrieve context: ${error}`);
    return [];
  }
}
async function reindexDocument(documentId) {
  const docs = await getDocuments();
  const doc = docs.find((d) => d.id === documentId);
  if (!doc) {
    log("ERROR", `Document not found: ${documentId}`);
    return false;
  }
  if (!doc.filePath) {
    log("ERROR", `Document ${documentId} is missing filePath, cannot reindex`);
    return false;
  }
  if (!fs.existsSync(doc.filePath)) {
    log("ERROR", `Source file no longer exists: ${doc.filePath}`);
    return false;
  }
  try {
    await deleteDocument(documentId);
    const newDoc = await indexDocument(doc.filePath, doc.name, doc.type);
    if (newDoc) {
      log("INFO", `Document reindexed: ${doc.name}`);
      return true;
    }
    return false;
  } catch (error) {
    log("ERROR", `Failed to reindex document: ${error}`);
    return false;
  }
}
const LEMONSQUEEZY_API = "https://api.lemonsqueezy.com/v1";
async function validateLicenseKey(licenseKey) {
  try {
    log("INFO", "Validating license key...");
    const devKey = process.env.DEV_LICENSE_KEY;
    if (process.env.NODE_ENV === "development" && devKey && licenseKey === devKey) {
      log("WARN", "Development license key accepted (dev mode only)");
      await saveSettings({ licenseStatus: "active", licenseKey });
      return true;
    }
    const response = await fetch(`${LEMONSQUEEZY_API}/licenses/validate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        license_key: licenseKey
      })
    });
    if (!response.ok) {
      log("WARN", `License validation failed: HTTP ${response.status}`);
      await saveSettings({ licenseStatus: "invalid" });
      return false;
    }
    const data = await response.json();
    if (data.valid) {
      log("INFO", "License key validated successfully");
      await saveSettings({ licenseStatus: "active", licenseKey });
      return true;
    } else {
      log("WARN", "License key is invalid");
      await saveSettings({ licenseStatus: "invalid" });
      return false;
    }
  } catch (error) {
    log("ERROR", `License validation error: ${error}`);
    const settings = await getSettings();
    return settings.licenseStatus === "active";
  }
}
async function getLicenseStatus() {
  const settings = await getSettings();
  return settings.licenseStatus === "active";
}
class StyleProfileService {
  /**
   * Get the complete style profile
   */
  async getProfile() {
    return await getStyleProfile();
  }
  /**
   * Get style for a specific chat context.
   * Merges global style with per-chat overrides.
   */
  async getStyleForChat(chatId) {
    const profile = await getStyleProfile();
    const chatStyle = profile.perChat[chatId];
    if (!chatStyle) {
      return profile.global;
    }
    return {
      ...profile.global,
      ...chatStyle.styleOverrides,
      // Merge vocabulary lists distinctively
      vocabulary: [.../* @__PURE__ */ new Set([
        ...profile.global.vocabulary || [],
        ...chatStyle.styleOverrides.vocabulary || []
      ])],
      bannedPhrases: [.../* @__PURE__ */ new Set([
        ...profile.global.bannedPhrases || [],
        ...chatStyle.styleOverrides.bannedPhrases || []
      ])],
      // Use specific sample messages if available, otherwise fall back to global
      sampleMessages: chatStyle.sampleMessages && chatStyle.sampleMessages.length > 0 ? chatStyle.sampleMessages : profile.global.sampleMessages
    };
  }
  /**
   * Update global style patterns derived from analysis
   */
  async updateGlobalStyle(patterns) {
    const profile = await getStyleProfile();
    const updatedGlobal = {
      ...profile.global,
      ...patterns,
      // Deep merge patterns object
      patterns: {
        ...profile.global.patterns,
        ...patterns.patterns || {}
      }
    };
    await saveStyleProfile({ global: updatedGlobal });
    log("INFO", "Updated global style profile");
  }
  /**
   * Set a per-chat override
   */
  async setChatOverride(chatId, override) {
    const profile = await getStyleProfile();
    const currentChat = profile.perChat[chatId] || {
      styleOverrides: {},
      sampleMessages: []
    };
    const updatedChat = {
      ...currentChat,
      ...override,
      styleOverrides: {
        ...currentChat.styleOverrides,
        ...override.styleOverrides || {}
      }
    };
    await saveStyleProfile({
      perChat: {
        ...profile.perChat,
        [chatId]: updatedChat
      }
    });
    log("INFO", `Updated style override for chat ${chatId}`);
  }
  /**
   * Add a learned vocabulary item
   */
  async addVocabulary(word) {
    const profile = await getStyleProfile();
    if (!profile.global.vocabulary.includes(word)) {
      await this.updateGlobalStyle({
        vocabulary: [...profile.global.vocabulary, word]
      });
    }
  }
  /**
   * Remove a vocabulary item (correction)
   */
  async removeVocabulary(word) {
    const profile = await getStyleProfile();
    await this.updateGlobalStyle({
      vocabulary: profile.global.vocabulary.filter((w) => w !== word)
    });
  }
  /**
   * Add a sample message manually or from extraction
   */
  async addGlobalSample(message) {
    const profile = await getStyleProfile();
    const newSamples = [message, ...profile.global.sampleMessages].slice(0, 20);
    await this.updateGlobalStyle({ sampleMessages: newSamples });
  }
}
const styleProfileService = new StyleProfileService();
class MoodDetectionService {
  static instance;
  emotionKeywords = {};
  constructor() {
    this.initializeEmotionKeywords();
  }
  static getInstance() {
    if (!MoodDetectionService.instance) {
      MoodDetectionService.instance = new MoodDetectionService();
    }
    return MoodDetectionService.instance;
  }
  initializeEmotionKeywords() {
    this.emotionKeywords = {
      happy: [
        "happy",
        "joy",
        "excited",
        "great",
        "awesome",
        "amazing",
        "wonderful",
        "fantastic",
        "love",
        "like",
        "cool",
        "nice",
        "perfect",
        "best",
        "😁",
        "😃",
        "😄",
        "😊",
        "😍",
        "🥰",
        "😎",
        "🥳",
        "🎉",
        "🎊"
      ],
      sad: [
        "sad",
        "unhappy",
        "depressed",
        "down",
        "blue",
        "gloomy",
        "miserable",
        "heartbroken",
        "tears",
        "cry",
        "crying",
        "😞",
        "😢",
        "😭",
        "🙁",
        "😕"
      ],
      angry: [
        "angry",
        "mad",
        "furious",
        "rage",
        "hate",
        "annoyed",
        "frustrated",
        "pissed",
        "upset",
        "mad",
        "😡",
        "😠",
        "🤬",
        "fuming",
        "livid"
      ],
      frustrated: [
        "frustrated",
        "stressed",
        "overwhelmed",
        "tired",
        "exhausted",
        "fed up",
        "annoyed",
        "irritated",
        "impatient",
        "why",
        "when",
        "still",
        "again"
      ],
      neutral: [
        "ok",
        "fine",
        "good",
        "normal",
        "average",
        "standard",
        "regular",
        "usual",
        "typical",
        "alright",
        "k",
        "ok",
        "sure",
        "yes",
        "no"
      ],
      anxious: [
        "worried",
        "anxious",
        "nervous",
        "stressed",
        "tense",
        "uneasy",
        "scared",
        "fear",
        "afraid",
        "concerned",
        "😰",
        "😟",
        "😨",
        "😧"
      ],
      surprised: [
        "wow",
        "oh",
        "really",
        "amazing",
        "incredible",
        "unbelievable",
        "shocking",
        "unexpected",
        "😮",
        "😯",
        "😲",
        "🤯"
      ],
      confused: [
        "confused",
        "lost",
        "don't understand",
        "what",
        "how",
        "why",
        "huh",
        "??",
        "???",
        "explain",
        "clarify",
        "🤔"
      ]
    };
  }
  /**
   * Analyze message text for emotional content
   */
  async detectMood(message, contactId) {
    const settings = await getSettings();
    if (!settings.moodDetection.enabled) {
      return {
        emotion: "neutral",
        confidence: 0.5,
        tone: "neutral",
        keywords: [],
        suggestions: []
      };
    }
    const text = message.toLowerCase();
    const words = this.tokenizeText(text);
    const emotionScores = this.calculateEmotionScores(words);
    const dominantEmotion = this.findDominantEmotion(emotionScores);
    const confidence = emotionScores[dominantEmotion] || 0.5;
    const tone = this.calculateTone(text, emotionScores);
    const keywords = this.extractKeywords(text, dominantEmotion);
    const suggestions = this.generateSuggestions(dominantEmotion, tone, text);
    log("INFO", `Mood detected: ${dominantEmotion} (${confidence.toFixed(2)}) for contact ${contactId || "unknown"}`);
    return {
      emotion: dominantEmotion,
      confidence,
      tone,
      keywords,
      suggestions
    };
  }
  /**
   * Get mood profile for a contact
   */
  async getMoodProfile(contactId) {
    return {
      id: contactId,
      contactId,
      emotions: {
        happy: 0.3,
        sad: 0.1,
        angry: 0.2,
        neutral: 0.4
      },
      lastUpdated: Date.now(),
      averageTone: "neutral"
    };
  }
  /**
   * Update mood profile with new detection
   */
  async updateMoodProfile(contactId, result) {
    log("INFO", `Updated mood profile for ${contactId}: ${result.emotion}`);
  }
  /**
   * Get response tone adjustment based on detected mood
   */
  getResponseToneAdjustment(detectedMood) {
    const { emotion, confidence, tone: _tone } = detectedMood;
    let responseTone = "professional";
    const adjustments = [];
    if (confidence > 0.7) {
      switch (emotion) {
        case "happy":
        case "excited":
          responseTone = "enthusiastic";
          adjustments.push("Match their energy level");
          adjustments.push("Use positive language");
          break;
        case "sad":
        case "depressed":
          responseTone = "empathetic";
          adjustments.push("Be gentle and understanding");
          adjustments.push("Avoid overly cheerful language");
          adjustments.push("Offer support");
          break;
        case "angry":
        case "frustrated":
          responseTone = "empathetic";
          adjustments.push("Stay calm and professional");
          adjustments.push("Acknowledge their feelings");
          adjustments.push("Avoid defensive language");
          break;
        case "anxious":
          responseTone = "empathetic";
          adjustments.push("Provide clear, reassuring information");
          adjustments.push("Avoid overwhelming details");
          break;
        case "neutral":
          responseTone = "professional";
          adjustments.push("Maintain standard tone");
          break;
        default:
          responseTone = "professional";
      }
    } else {
      responseTone = "professional";
      adjustments.push("Low confidence in mood detection");
      adjustments.push("Use neutral, professional tone");
    }
    return { tone: responseTone, adjustments };
  }
  tokenizeText(text) {
    const cleanText = text.replace(/[^\w\s]/g, " ").toLowerCase();
    return cleanText.split(/\s+/).filter((word) => word.length > 0);
  }
  calculateEmotionScores(words) {
    const scores = {};
    for (const [emotion, keywords] of Object.entries(this.emotionKeywords)) {
      let score = 0;
      for (const word of words) {
        if (keywords.includes(word)) {
          score += 1;
        }
      }
      scores[emotion] = Math.min(score / Math.max(words.length, 1), 1);
    }
    return scores;
  }
  findDominantEmotion(scores) {
    let dominant = "neutral";
    let maxScore = 0;
    for (const [emotion, score] of Object.entries(scores)) {
      if (score > maxScore) {
        maxScore = score;
        dominant = emotion;
      }
    }
    return dominant;
  }
  calculateTone(text, emotionScores) {
    if (text.includes("!") && (emotionScores.happy || 0) > 0.3) return "positive";
    if (text.includes("??") || text.includes("???")) return "negative";
    if (text.includes("thank") || text.includes("please")) return "positive";
    if (text.includes("sorry") || text.includes("apologize")) return "negative";
    const positiveEmotions = ["happy", "excited", "amazing", "love", "great"];
    const negativeEmotions = ["sad", "angry", "frustrated", "hate", "bad"];
    let positiveScore = 0;
    let negativeScore = 0;
    for (const emotion of positiveEmotions) {
      positiveScore += emotionScores[emotion] || 0;
    }
    for (const emotion of negativeEmotions) {
      negativeScore += emotionScores[emotion] || 0;
    }
    if (positiveScore > negativeScore) return "positive";
    if (negativeScore > positiveScore) return "negative";
    return "neutral";
  }
  extractKeywords(text, emotion) {
    const keywords = this.emotionKeywords[emotion] || [];
    const foundKeywords = [];
    for (const keyword of keywords) {
      if (text.toLowerCase().includes(keyword)) {
        foundKeywords.push(keyword);
      }
    }
    return foundKeywords.slice(0, 5);
  }
  generateSuggestions(emotion, _tone, text) {
    const suggestions = [];
    switch (emotion) {
      case "happy":
        suggestions.push("Acknowledge their positive mood");
        suggestions.push("Keep the conversation upbeat");
        break;
      case "sad":
        suggestions.push("Show empathy and understanding");
        suggestions.push("Avoid overly cheerful responses");
        break;
      case "angry":
        suggestions.push("Stay calm and professional");
        suggestions.push("Address their concerns directly");
        break;
      case "frustrated":
        suggestions.push("Provide clear, concise answers");
        suggestions.push("Avoid adding to their frustration");
        break;
      case "anxious":
        suggestions.push("Provide reassurance");
        suggestions.push("Keep responses simple and clear");
        break;
      default:
        suggestions.push("Maintain professional tone");
    }
    if (text.includes("help")) {
      suggestions.push("Offer specific assistance");
    }
    if (text.includes("when") || text.includes("time")) {
      suggestions.push("Provide clear timeline information");
    }
    if (text.includes("why")) {
      suggestions.push("Explain the reasoning clearly");
    }
    return suggestions;
  }
}
const moodDetectionService = MoodDetectionService.getInstance();
class AnalyticsService {
  static instance;
  messageHistory = [];
  MAX_HISTORY_SIZE = 1e4;
  broadcast;
  constructor() {
  }
  setBroadcast(fn) {
    this.broadcast = fn;
  }
  static getInstance() {
    if (!AnalyticsService.instance) {
      AnalyticsService.instance = new AnalyticsService();
    }
    return AnalyticsService.instance;
  }
  /**
   * Track a message sent or received
   */
  async trackMessage(messageId, direction, contactId, contactName, messageText, wasAutoReplied = false, replyText) {
    const settings = await getSettings();
    if (!settings.personalAnalytics.enabled) {
      return;
    }
    const now = Date.now();
    const dateStr = (/* @__PURE__ */ new Date()).toISOString().split("T")[0] ?? "";
    const messageLength = messageText ? messageText.length : 0;
    const currentStats = await getStats();
    let uniqueContacts = new Set(currentStats.uniqueContactIds || []);
    let dailyContacts = new Set(currentStats.dailyUniqueContactIds || []);
    let lastReset = currentStats.lastResetDate;
    let leads = currentStats.leadsCaptured || 0;
    let customersHelped = currentStats.customersHelped || 0;
    let statsUpdated = false;
    if (lastReset !== dateStr) {
      dailyContacts.clear();
      lastReset = dateStr;
      statsUpdated = true;
    }
    if (!uniqueContacts.has(contactId)) {
      uniqueContacts.add(contactId);
      customersHelped++;
      statsUpdated = true;
    }
    if (!dailyContacts.has(contactId)) {
      dailyContacts.add(contactId);
      statsUpdated = true;
    }
    if (direction === "sent" && messageText) {
      const leadKeywords = /price|cost|how much|buy|interested|purchase/i;
      if (leadKeywords.test(messageText)) {
        leads++;
        statsUpdated = true;
        log("INFO", `Lead Detected: ${contactId}`);
      }
    }
    if (statsUpdated) {
      await saveStats({
        uniqueContactIds: Array.from(uniqueContacts),
        dailyUniqueContactIds: Array.from(dailyContacts),
        lastResetDate: lastReset,
        customersHelped,
        leadsCaptured: leads
      });
    }
    log("INFO", `Analytics Debug: Updated Stats? ${statsUpdated}. Unique Contacts: ${uniqueContacts.size}. Daily: ${dailyContacts.size}`);
    const analyticsEntry = {
      messageId,
      timestamp: now,
      direction,
      contactId,
      contactName,
      messageLength,
      wasAutoReplied,
      replyText
    };
    if (direction === "sent" && messageText) {
      const receivedMessage = this.messageHistory.filter((m) => m.direction === "received" && m.contactId === contactId).sort((a, b) => b.timestamp - a.timestamp)[0];
      if (receivedMessage) {
        analyticsEntry.responseTime = now - receivedMessage.timestamp;
      }
    }
    this.messageHistory.push(analyticsEntry);
    if (this.messageHistory.length > this.MAX_HISTORY_SIZE) {
      this.messageHistory = this.messageHistory.slice(-this.MAX_HISTORY_SIZE);
    }
    if (direction === "sent") {
      await incrementStats({ messagesSent: 1 });
      await trackInteraction(contactId);
      const timeSaved = this.calculateTimeSaved(messageLength, wasAutoReplied);
      await incrementStats({ timeSavedMinutes: timeSaved });
    }
    if (direction === "received" && messageText) {
      const leadKeywords = /price|cost|how much|buy|interested|purchase|pay|account/i;
      if (leadKeywords.test(messageText)) {
        await incrementStats({ leadsCaptured: 1 });
        log("INFO", `Lead Detected: ${contactId}`);
      }
    }
    if (this.broadcast) {
      const freshStats = await getStats();
      this.broadcast("stats:on-update", freshStats);
    }
    log("INFO", `Tracked ${direction} message for ${contactId} (${messageLength} chars)`);
  }
  /**
   * Get comprehensive analytics data
   */
  async getAnalytics() {
    const settings = await getSettings();
    if (!settings.personalAnalytics.enabled) {
      return this.getEmptyMetrics();
    }
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1e3;
    const oneWeek = 7 * oneDay;
    const oneMonth = 30 * oneDay;
    const dailyData = this.calculateAnalyticsForPeriod(now - oneDay, now);
    const weeklyData = this.calculateAnalyticsForPeriod(now - oneWeek, now);
    const monthlyData = this.calculateAnalyticsForPeriod(now - oneMonth, now);
    const allTimeData = this.calculateAnalyticsForPeriod(0, now);
    return {
      daily: dailyData,
      weekly: weeklyData,
      monthly: monthlyData,
      allTime: allTimeData
    };
  }
  /**
   * Get specific analytics for a time period
   */
  getAnalyticsForPeriod(startDate, endDate) {
    const start = startDate.getTime();
    const end = endDate.getTime();
    return this.calculateAnalyticsForPeriod(start, end);
  }
  /**
   * Export analytics data
   */
  async exportAnalytics(format) {
    const analytics = await this.getAnalytics();
    if (format === "json") {
      return JSON.stringify(analytics, null, 2);
    } else {
      return this.convertToCSV(analytics);
    }
  }
  /**
   * Get message history for analysis
   */
  getMessageHistory(limit = 1e3) {
    return this.messageHistory.slice(-limit);
  }
  /**
   * Clear analytics data
   */
  async clearAnalytics() {
    this.messageHistory = [];
    log("INFO", "Analytics data cleared");
  }
  calculateAnalyticsForPeriod(start, end) {
    const periodMessages = this.messageHistory.filter(
      (m) => m.timestamp >= start && m.timestamp <= end
    );
    const sentMessages = periodMessages.filter((m) => m.direction === "sent");
    const receivedMessages = periodMessages.filter((m) => m.direction === "received");
    const messagesSent = sentMessages.length;
    const messagesReceived = receivedMessages.length;
    const timeSavedMinutes = sentMessages.reduce((total, m) => total + (m.responseTime || 0) / 6e4, 0);
    const responseTimes = sentMessages.map((m) => m.responseTime).filter(Boolean);
    const averageResponseTime = responseTimes.length > 0 ? responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length : 0;
    const engagementRate = messagesReceived > 0 ? messagesSent / messagesReceived * 100 : 0;
    const moodDistribution = this.calculateMoodDistribution(periodMessages);
    const peakUsageHours = this.calculatePeakUsageHours(periodMessages);
    const contactCategories = this.calculateContactCategories(periodMessages);
    const responsePatterns = this.calculateResponsePatterns(sentMessages);
    return {
      messagesSent,
      messagesReceived,
      timeSavedMinutes,
      averageResponseTime,
      engagementRate,
      moodDistribution,
      peakUsageHours,
      contactCategories,
      responsePatterns
    };
  }
  calculateMoodDistribution(messages) {
    const moodCounts = {};
    for (const message of messages) {
      if (message.mood) {
        moodCounts[message.mood] = (moodCounts[message.mood] || 0) + 1;
      }
    }
    return moodCounts;
  }
  calculatePeakUsageHours(messages) {
    const hourCounts = {};
    for (const message of messages) {
      const hour = new Date(message.timestamp).getHours();
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    }
    const sortedHours = Object.entries(hourCounts).sort(([, a], [, b]) => b - a).slice(0, 3).map(([hour]) => parseInt(hour));
    return sortedHours;
  }
  calculateContactCategories(messages) {
    const categoryCounts = {};
    for (const message of messages) {
      const category = message.category || "uncategorized";
      categoryCounts[category] = (categoryCounts[category] || 0) + 1;
    }
    return categoryCounts;
  }
  calculateResponsePatterns(sentMessages) {
    const quickThreshold = 5 * 60 * 1e3;
    const delayedThreshold = 30 * 60 * 1e3;
    let quickReplies = 0;
    let delayedReplies = 0;
    let noReplies = 0;
    for (const message of sentMessages) {
      if (message.responseTime) {
        if (message.responseTime <= quickThreshold) {
          quickReplies++;
        } else if (message.responseTime <= delayedThreshold) {
          delayedReplies++;
        }
      } else {
        noReplies++;
      }
    }
    return { quickReplies, delayedReplies, noReplies };
  }
  calculateTimeSaved(messageLength, wasAutoReplied) {
    if (!wasAutoReplied) return 0;
    const baseTimePerChar = 0.1;
    const complexityMultiplier = messageLength > 100 ? 1.5 : 1;
    const estimatedTime = messageLength * baseTimePerChar * complexityMultiplier / 60;
    return Math.max(estimatedTime, 0.1);
  }
  getEmptyMetrics() {
    const emptyData = {
      messagesSent: 0,
      messagesReceived: 0,
      timeSavedMinutes: 0,
      averageResponseTime: 0,
      engagementRate: 0,
      moodDistribution: {},
      peakUsageHours: [],
      contactCategories: {},
      responsePatterns: {
        quickReplies: 0,
        delayedReplies: 0,
        noReplies: 0
      }
    };
    return {
      daily: emptyData,
      weekly: emptyData,
      monthly: emptyData,
      allTime: emptyData
    };
  }
  convertToCSV(metrics) {
    const headers = [
      "Period",
      "Messages Sent",
      "Messages Received",
      "Time Saved (min)",
      "Avg Response Time (ms)",
      "Engagement Rate (%)",
      "Peak Hours",
      "Mood Distribution"
    ];
    const rows = [
      headers.join(","),
      this.formatCSVRow("Daily", metrics.daily),
      this.formatCSVRow("Weekly", metrics.weekly),
      this.formatCSVRow("Monthly", metrics.monthly),
      this.formatCSVRow("All Time", metrics.allTime)
    ];
    return rows.join("\n");
  }
  formatCSVRow(period, data) {
    const peakHours = Object.values(data.peakUsageHours).join("-");
    const moodDist = Object.entries(data.moodDistribution).map(([mood, count]) => `${mood}:${count}`).join("|");
    return [
      period,
      data.messagesSent,
      data.messagesReceived,
      data.timeSavedMinutes.toFixed(2),
      data.averageResponseTime.toFixed(2),
      data.engagementRate.toFixed(2),
      peakHours,
      moodDist
    ].join(",");
  }
}
const analyticsService = AnalyticsService.getInstance();
class ContactManagementService {
  static instance;
  constructor() {
  }
  static getInstance() {
    if (!ContactManagementService.instance) {
      ContactManagementService.instance = new ContactManagementService();
    }
    return ContactManagementService.instance;
  }
  /**
   * Get all contacts
   */
  async getContacts() {
    const settings = await getSettings();
    return settings.contacts || [];
  }
  /**
   * Load contacts from WhatsApp Web client
   */
  async loadWhatsAppContacts() {
    try {
      const { whatsappClient } = await Promise.resolve().then(() => index);
      if (!whatsappClient || whatsappClient.getStatus() !== "connected") {
        log("WARN", "WhatsApp client not connected, cannot load contacts");
        return { loaded: 0, skipped: 0 };
      }
      const waContacts = await whatsappClient?.getContacts() || [];
      const settings = await getSettings();
      const existingContacts = settings.contacts || [];
      let loaded = 0;
      let skipped = 0;
      for (const waContact of waContacts) {
        if (waContact.isGroup || waContact.isWAContact === false) {
          skipped++;
          continue;
        }
        const contactData = {
          name: waContact.name || waContact.pushname || waContact.number || "Unknown",
          number: waContact.number || waContact.id.user,
          isSaved: waContact.isMyContact || false,
          categories: [],
          personalNotes: []
        };
        const exists = existingContacts.find((c) => c.number === contactData.number);
        if (exists) {
          skipped++;
          continue;
        }
        const contact = {
          ...contactData,
          id: `contact_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          createdAt: Date.now()
        };
        existingContacts.push(contact);
        loaded++;
      }
      settings.contacts = existingContacts;
      settings.lastContactSync = Date.now();
      await saveSettings(settings);
      log("INFO", `Loaded ${loaded} contacts from WhatsApp, skipped ${skipped}`);
      return { loaded, skipped };
    } catch (error) {
      log("ERROR", `Failed to load WhatsApp contacts: ${error}`);
      return { loaded: 0, skipped: 0 };
    }
  }
  /**
   * Create test contacts for development
   */
  async createTestContacts() {
    try {
      const settings = await getSettings();
      const existingContacts = settings.contacts || [];
      let created = 0;
      const testContacts = [
        {
          name: "John Doe",
          number: "+1234567890",
          isSaved: true,
          categories: [],
          personalNotes: ["Regular customer", "Prefers email communication"]
        },
        {
          name: "Jane Smith",
          number: "+1234567891",
          isSaved: false,
          categories: [],
          personalNotes: ["New customer", "Interested in premium features"]
        },
        {
          name: "Bob Johnson",
          number: "+1234567892",
          isSaved: true,
          categories: [],
          personalNotes: ["VIP customer", "High priority"]
        },
        {
          name: "Alice Brown",
          number: "+1234567893",
          isSaved: false,
          categories: [],
          personalNotes: ["Potential lead", "Follow up needed"]
        },
        {
          name: "Charlie Wilson",
          number: "+1234567894",
          isSaved: true,
          categories: [],
          personalNotes: ["Technical support", "Needs assistance"]
        }
      ];
      for (const contactData of testContacts) {
        const exists = existingContacts.find((c) => c.number === contactData.number);
        if (exists) {
          continue;
        }
        const contact = {
          ...contactData,
          id: `contact_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          createdAt: Date.now()
        };
        existingContacts.push(contact);
        created++;
      }
      settings.contacts = existingContacts;
      await saveSettings(settings);
      log("INFO", `Created ${created} test contacts`);
      return { created };
    } catch (error) {
      log("ERROR", `Failed to create test contacts: ${error}`);
      return { created: 0 };
    }
  }
  /**
   * Get contact by ID
   */
  async getContactById(id) {
    const contacts = await this.getContacts();
    return contacts.find((contact) => contact.id === id) || null;
  }
  /**
   * Get contact by phone number
   */
  async getContactByNumber(number) {
    const contacts = await this.getContacts();
    return contacts.find((contact) => contact.number === number) || null;
  }
  /**
   * Add a new contact
   */
  async addContact(contactData) {
    const settings = await getSettings();
    const contact = {
      ...contactData,
      id: `contact_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      createdAt: Date.now()
    };
    settings.contacts = [...settings.contacts || [], contact];
    await saveSettings(settings);
    log("INFO", `Added contact: ${contact.name} (${contact.number})`);
    return contact;
  }
  /**
   * Update an existing contact
   */
  async updateContact(id, updates) {
    const settings = await getSettings();
    const contactIndex = settings.contacts.findIndex((c) => c.id === id);
    if (contactIndex === -1) {
      return null;
    }
    const currentContact = settings.contacts[contactIndex];
    if (!currentContact) return null;
    const updatedContact = {
      ...currentContact,
      ...updates,
      updatedAt: Date.now()
    };
    settings.contacts[contactIndex] = updatedContact;
    await saveSettings(settings);
    log("INFO", `Updated contact: ${updatedContact.name}`);
    return updatedContact;
  }
  /**
   * Delete a contact
   */
  async deleteContact(id) {
    const settings = await getSettings();
    const contactIndex = settings.contacts.findIndex((c) => c.id === id);
    if (contactIndex === -1) {
      return false;
    }
    settings.contactNotes = settings.contactNotes.filter((note) => note.contactId !== id);
    settings.contactCategories = settings.contactCategories.map((category) => ({
      ...category
    }));
    settings.contacts.splice(contactIndex, 1);
    await saveSettings(settings);
    log("INFO", `Deleted contact: ${id}`);
    return true;
  }
  /**
   * Search contacts with filters
   */
  async searchContacts(filter) {
    const contacts = await this.getContacts();
    let filtered = contacts.filter((contact) => {
      if (filter.query) {
        const searchLower = filter.query.toLowerCase();
        const matchesText = contact.name.toLowerCase().includes(searchLower) || contact.number.includes(searchLower);
        if (!matchesText) return false;
      }
      if (filter.categories && filter.categories.length > 0) {
        const hasCategory = contact.categories.some(
          (catId) => filter.categories.includes(catId)
        );
        if (!hasCategory) return false;
      }
      if (filter.isSaved !== void 0) {
        if (contact.isSaved !== filter.isSaved) return false;
      }
      return true;
    });
    if (filter.sortBy) {
      filtered.sort((a, b) => {
        let aValue, bValue;
        switch (filter.sortBy) {
          case "name":
            aValue = a.name.toLowerCase();
            bValue = b.name.toLowerCase();
            break;
          case "lastContacted":
            aValue = a.lastContacted || 0;
            bValue = b.lastContacted || 0;
            break;
          case "createdAt":
            aValue = a.createdAt;
            bValue = b.createdAt;
            break;
          default:
            return 0;
        }
        if (aValue < bValue) return filter.sortOrder === "asc" ? -1 : 1;
        if (aValue > bValue) return filter.sortOrder === "asc" ? 1 : -1;
        return 0;
      });
    }
    return filtered;
  }
  /**
   * Assign categories to a contact
   */
  async assignCategories(contactId, categoryIds) {
    const settings = await getSettings();
    const contactIndex = settings.contacts.findIndex((c) => c.id === contactId);
    if (contactIndex === -1) {
      return false;
    }
    const validCategories = settings.contactCategories.filter(
      (cat) => categoryIds.includes(cat.id)
    );
    if (validCategories.length !== categoryIds.length) {
      log("WARN", "Some categories do not exist");
      return false;
    }
    const contact = settings.contacts[contactIndex];
    if (!contact) return false;
    contact.categories = [...new Set(categoryIds)];
    await saveSettings(settings);
    log("INFO", `Assigned ${categoryIds.length} categories to contact: ${contact.name}`);
    return true;
  }
  /**
   * Batch assign categories using comma-separated input
   */
  async batchAssignCategories(categoryIds, contactNumbers) {
    const settings = await getSettings();
    let success = 0;
    let failed = 0;
    const validCategories = settings.contactCategories.filter(
      (cat) => categoryIds.includes(cat.id)
    );
    if (validCategories.length !== categoryIds.length) {
      log("WARN", "Some categories do not exist");
      return { success: 0, failed: contactNumbers.length };
    }
    for (const number of contactNumbers) {
      const contact = settings.contacts.find((c) => c.number === number);
      if (contact) {
        contact.categories = [.../* @__PURE__ */ new Set([...contact.categories, ...categoryIds])];
        success++;
      } else {
        failed++;
      }
    }
    await saveSettings(settings);
    log("INFO", `Batch assigned categories: ${success} success, ${failed} failed`);
    return { success, failed };
  }
  /**
   * Get contacts by category
   */
  async getContactsByCategory(categoryId) {
    const contacts = await this.getContacts();
    return contacts.filter((contact) => contact.categories.includes(categoryId));
  }
  /**
   * Update last contacted timestamp
   */
  async updateLastContacted(contactId) {
    const settings = await getSettings();
    const contact = settings.contacts.find((c) => c.id === contactId);
    if (contact) {
      contact.lastContacted = Date.now();
      await saveSettings(settings);
    }
  }
  /**
   * Import contacts from array
   */
  async importContacts(contacts) {
    const settings = await getSettings();
    let imported = 0;
    let skipped = 0;
    for (const contactData of contacts) {
      const existing = settings.contacts.find((c) => c.number === contactData.number);
      if (existing) {
        skipped++;
        continue;
      }
      const contact = {
        ...contactData,
        id: `contact_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        createdAt: Date.now()
      };
      settings.contacts.push(contact);
      imported++;
    }
    await saveSettings(settings);
    log("INFO", `Imported contacts: ${imported} imported, ${skipped} skipped`);
    return { imported, skipped };
  }
  /**
   * Export contacts to array
   */
  async exportContacts() {
    return await this.getContacts();
  }
  /**
   * Get all contact notes
   */
  async getContactNotes() {
    const settings = await getSettings();
    return settings.contactNotes || [];
  }
  /**
   * Get contact notes by contact ID
   */
  async getContactNotesByContact(contactId) {
    const notes = await this.getContactNotes();
    return notes.filter((note) => note.contactId === contactId);
  }
  /**
   * Add a contact note
   */
  async addContactNote(noteData) {
    const settings = await getSettings();
    const note = {
      ...noteData,
      id: `note_${Date.now()}_${Math.random().toString(36).substr(2, 9)} `,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    settings.contactNotes = [...settings.contactNotes || [], note];
    await saveSettings(settings);
    log("INFO", `Added note for contact: ${note.contactId} `);
    return note;
  }
  /**
   * Update a contact note
   */
  async updateContactNote(id, updates) {
    const settings = await getSettings();
    const noteIndex = settings.contactNotes.findIndex((n) => n.id === id);
    if (noteIndex === -1) {
      return null;
    }
    const currentNote = settings.contactNotes[noteIndex];
    if (!currentNote) return null;
    const updatedNote = {
      ...currentNote,
      ...updates,
      updatedAt: Date.now()
    };
    settings.contactNotes[noteIndex] = updatedNote;
    await saveSettings(settings);
    log("INFO", `Updated note: ${updatedNote.title} `);
    return updatedNote;
  }
  /**
   * Delete a contact note
   */
  async deleteContactNote(id) {
    const settings = await getSettings();
    const noteIndex = settings.contactNotes.findIndex((n) => n.id === id);
    if (noteIndex === -1) {
      return false;
    }
    settings.contactNotes.splice(noteIndex, 1);
    await saveSettings(settings);
    log("INFO", `Deleted note: ${id} `);
    return true;
  }
  /**
   * Sync contacts from WhatsApp (called when new messages arrive)
   */
  async syncContactFromWhatsApp(contactData) {
    const existing = await this.getContactByNumber(contactData.number);
    if (existing) {
      return await this.updateContact(existing.id, {
        name: contactData.name,
        isSaved: contactData.isSaved
      });
    } else {
      return await this.addContact({
        name: contactData.name,
        number: contactData.number,
        isSaved: contactData.isSaved,
        categories: [],
        personalNotes: []
      });
    }
  }
  /**
   * Get contact statistics
   */
  async getContactStats() {
    const contacts = await this.getContacts();
    const categories = await this.getContactCategories();
    const stats = {
      total: contacts.length,
      saved: contacts.filter((c) => c.isSaved).length,
      unsaved: contacts.filter((c) => !c.isSaved).length,
      byCategory: {}
    };
    for (const category of categories) {
      stats.byCategory[category.name] = contacts.filter(
        (c) => c.categories.includes(category.id)
      ).length;
    }
    return stats;
  }
  /**
   * Get all contact categories
   */
  async getContactCategories() {
    const settings = await getSettings();
    return settings.contactCategories || [];
  }
  /**
   * Add a new contact category
   */
  async addContactCategory(categoryData) {
    const settings = await getSettings();
    const category = {
      ...categoryData,
      id: `category_${Date.now()}_${Math.random().toString(36).substr(2, 9)} `
    };
    settings.contactCategories = [...settings.contactCategories || [], category];
    await saveSettings(settings);
    log("INFO", `Added contact category: ${category.name} `);
    return category;
  }
  /**
   * Update a contact category
   */
  async updateContactCategory(id, updates) {
    const settings = await getSettings();
    const categoryIndex = settings.contactCategories.findIndex((c) => c.id === id);
    if (categoryIndex === -1) {
      return null;
    }
    const currentCategory = settings.contactCategories[categoryIndex];
    if (!currentCategory) return null;
    const updatedCategory = {
      ...currentCategory,
      ...updates
    };
    settings.contactCategories[categoryIndex] = updatedCategory;
    await saveSettings(settings);
    log("INFO", `Updated category: ${updatedCategory.name} `);
    return updatedCategory;
  }
  /**
   * Delete a contact category
   */
  async deleteContactCategory(id) {
    const settings = await getSettings();
    const categoryIndex = settings.contactCategories.findIndex((c) => c.id === id);
    if (categoryIndex === -1) {
      return false;
    }
    settings.contacts = settings.contacts.map((contact) => ({
      ...contact,
      categories: contact.categories.filter((catId) => catId !== id)
    }));
    settings.contactCategories.splice(categoryIndex, 1);
    await saveSettings(settings);
    log("INFO", `Deleted category: ${id} `);
    return true;
  }
  /**
   * Debug: Get contact system status
   */
  async getContactSystemStatus() {
    const settings = await getSettings();
    const contacts = settings.contacts || [];
    const notes = settings.contactNotes || [];
    const categories = settings.contactCategories || [];
    const hasTestContacts = contacts.some(
      (c) => c.personalNotes.some(
        (note) => note.includes("test") || note.includes("Test") || note.includes("regular customer") || note.includes("new customer")
      )
    );
    let whatsappConnected = false;
    try {
      const { whatsappClient } = await Promise.resolve().then(() => index);
      whatsappConnected = whatsappClient !== null && whatsappClient.getStatus() === "connected";
    } catch (error) {
      log("DEBUG", "Could not check WhatsApp connection status");
    }
    return {
      totalContacts: contacts.length,
      totalNotes: notes.length,
      totalCategories: categories.length,
      lastSyncTime: settings.lastContactSync,
      hasTestContacts,
      whatsappConnected
    };
  }
  /**
   * Debug: Get detailed contact information
   */
  async getContactDebugInfo(contactId) {
    const contact = await this.getContactById(contactId);
    const notes = await this.getContactNotesByContact(contactId);
    const settings = await getSettings();
    const categories = settings.contactCategories || [];
    const contactCategories = categories.filter(
      (cat) => contact?.categories.includes(cat.id)
    );
    let aiContext = null;
    try {
      const { getRecentHistory: getRecentHistory2, recallMemory: recallMemory2 } = await Promise.resolve().then(() => conversationMemory_service);
      if (contact) {
        const recentHistory = await getRecentHistory2(contact.number, 5);
        const semanticMemory = await recallMemory2(contact.number, "debug", 3);
        aiContext = {
          recentHistory,
          semanticMemory,
          hasMemory: recentHistory.length > 0 || semanticMemory.length > 0
        };
      }
    } catch (error) {
      log("DEBUG", "Could not fetch AI context for contact");
    }
    return {
      contact,
      notes,
      categories: contactCategories,
      aiContext
    };
  }
  /**
   * Clear all contacts (for testing)
   */
  async clearAllContacts() {
    try {
      const settings = await getSettings();
      settings.contacts = [];
      settings.contactNotes = [];
      await saveSettings(settings);
      log("INFO", "Cleared all contacts and notes");
      return true;
    } catch (error) {
      log("ERROR", `Failed to clear contacts: ${error}`);
      return false;
    }
  }
}
class PersonalContextService {
  static instance;
  contextCache = /* @__PURE__ */ new Map();
  CACHE_TTL = 5 * 60 * 1e3;
  // 5 minutes
  contactManagementService;
  constructor() {
    this.contactManagementService = ContactManagementService.getInstance();
  }
  static getInstance() {
    if (!PersonalContextService.instance) {
      PersonalContextService.instance = new PersonalContextService();
    }
    return PersonalContextService.instance;
  }
  /**
   * Get enriched personal context for a contact
   */
  async getPersonalContext(contactId, contactName, messageText) {
    const settings = await getSettings();
    if (!settings.edition || settings.edition === "business") {
      return null;
    }
    const cached = this.contextCache.get(contactId);
    if (cached && Date.now() - cached.conversationHistory.lastMessage.length < this.CACHE_TTL) {
      return cached;
    }
    const contact = await this.contactManagementService.getContactById(contactId);
    const contactNotes = await this.contactManagementService.getContactNotesByContact(contactId);
    const personalContext = {
      contactId,
      contactName: contactName || contact?.name,
      category: this.getContactCategory(contact),
      personalNotes: this.getPersonalNotes(contactId, settings.personalNotes),
      contactNotes: contactNotes.map((note) => `${note.title}: ${note.content}`),
      moodProfile: await this.getMoodProfile(contactId),
      responsePreferences: this.getResponsePreferences(contactId, settings),
      conversationHistory: this.getConversationHistory(contactId, messageText)
    };
    this.contextCache.set(contactId, personalContext);
    return personalContext;
  }
  /**
   * Enrich AI prompt with personal context
   */
  async enrichPrompt(contactId, contactName, messageText, basePrompt) {
    const context = await this.getPersonalContext(contactId, contactName, messageText);
    if (!context) {
      return basePrompt;
    }
    const enrichment = this.buildContextEnrichment(context, messageText);
    const enrichedPrompt = `${basePrompt}

--- PERSONAL CONTEXT ---
${enrichment.personalNotes}
${enrichment.contactNotes}
${enrichment.contactCategory}
${enrichment.moodContext}
${enrichment.responseGuidance}
${enrichment.conversationMemory}
--- END PERSONAL CONTEXT ---

IMPORTANT: Use this personal context to make your response more relevant and personalized. Consider the contact's category, mood, and preferences when crafting your reply.`;
    return enrichedPrompt;
  }
  /**
   * Update personal context with new interaction
   */
  async updatePersonalContext(contactId, contactName, messageText, responseText) {
    const settings = await getSettings();
    if (!settings.edition || settings.edition === "business") {
      return;
    }
    const moodResult = await moodDetectionService.detectMood(messageText, contactId);
    await moodDetectionService.updateMoodProfile(contactId, moodResult);
    await this.contactManagementService.updateLastContacted(contactId);
    const cached = this.contextCache.get(contactId);
    if (cached) {
      cached.conversationHistory.lastMessage = messageText;
      cached.conversationHistory.lastResponse = responseText;
      cached.conversationHistory.topics = this.extractTopics(messageText, responseText);
      cached.conversationHistory.sentimentTrend = this.calculateSentimentTrend(cached.conversationHistory);
      cached.moodProfile = {
        dominantEmotion: moodResult.emotion,
        averageTone: moodResult.tone,
        lastUpdated: Date.now()
      };
    }
    log("INFO", `Updated personal context for ${contactName || contactId}`);
  }
  /**
   * Get response tone adjustment based on personal context
   */
  getResponseToneAdjustment(context) {
    if (!context) {
      return { tone: "professional", adjustments: [] };
    }
    const { moodProfile, responsePreferences, category } = context;
    let tone = responsePreferences.preferredTone;
    const adjustments = [];
    if (moodProfile) {
      const moodAdjustment = this.getMoodBasedToneAdjustment(moodProfile.dominantEmotion);
      if (moodAdjustment) {
        tone = moodAdjustment;
        adjustments.push(`Adjust tone for ${moodProfile.dominantEmotion} mood`);
      }
    }
    if (category) {
      const categoryAdjustment = this.getCategoryBasedToneAdjustment(category);
      if (categoryAdjustment) {
        adjustments.push(`Consider ${category} relationship context`);
      }
    }
    if (responsePreferences.emojiPreference === "none") {
      adjustments.push("Avoid using emojis");
    } else if (responsePreferences.emojiPreference === "heavy") {
      adjustments.push("Use emojis liberally");
    }
    if (responsePreferences.responseLength === "short") {
      adjustments.push("Keep response concise");
    } else if (responsePreferences.responseLength === "long") {
      adjustments.push("Provide detailed response");
    }
    return { tone, adjustments };
  }
  /**
   * Clear personal context cache
   */
  clearCache() {
    this.contextCache.clear();
    log("INFO", "Personal context cache cleared");
  }
  getContactCategory(contact) {
    if (!contact || !contact.categories || contact.categories.length === 0) {
      return "General";
    }
    return contact.categories.join(", ");
  }
  getPersonalNotes(contactId, notes) {
    return notes.filter((note) => note.content.toLowerCase().includes(contactId.toLowerCase()) || note.title.toLowerCase().includes(contactId.toLowerCase())).map((note) => note.content);
  }
  async getMoodProfile(contactId) {
    try {
      const profile = await moodDetectionService.getMoodProfile(contactId);
      if (profile) {
        return {
          dominantEmotion: Object.keys(profile.emotions).reduce(
            (a, b) => (profile.emotions[a] || 0) > (profile.emotions[b] || 0) ? a : b
          ),
          averageTone: profile.averageTone,
          lastUpdated: profile.lastUpdated
        };
      }
    } catch (error) {
      log("WARN", `Failed to get mood profile for ${contactId}: ${error}`);
    }
    return void 0;
  }
  getResponsePreferences(_contactId, _settings) {
    return {
      preferredTone: "professional",
      responseLength: "medium",
      emojiPreference: "moderate"
    };
  }
  getConversationHistory(_contactId, messageText) {
    return {
      lastMessage: messageText || "",
      lastResponse: "",
      topics: messageText ? this.extractTopics(messageText, "") : [],
      sentimentTrend: "stable"
    };
  }
  buildContextEnrichment(context, _messageText) {
    const personalNotes = context.personalNotes.length > 0 ? `Personal Notes: ${context.personalNotes.join("; ")}` : "No personal notes available";
    const contactNotes = context.contactNotes.length > 0 ? `Contact Notes: ${context.contactNotes.join("; ")}` : "No contact notes available";
    const contactCategory = context.category ? `Contact Category: ${context.category}` : "Contact Category: General";
    const moodContext = context.moodProfile ? `Current Mood: ${context.moodProfile.dominantEmotion} (${context.moodProfile.averageTone} tone)` : "Current Mood: Unknown";
    const responseGuidance = `Response Preferences: ${context.responsePreferences.preferredTone} tone, ${context.responsePreferences.responseLength} length, ${context.responsePreferences.emojiPreference} emoji usage`;
    const conversationMemory = context.conversationHistory.topics.length > 0 ? `Recent Topics: ${context.conversationHistory.topics.join(", ")}` : "No recent topics";
    return {
      personalNotes,
      contactNotes,
      contactCategory,
      moodContext,
      responseGuidance,
      conversationMemory
    };
  }
  getMoodBasedToneAdjustment(emotion) {
    switch (emotion) {
      case "happy":
      case "excited":
        return "enthusiastic";
      case "sad":
      case "depressed":
        return "empathetic";
      case "angry":
      case "frustrated":
        return "empathetic";
      case "anxious":
        return "empathetic";
      case "neutral":
        return "professional";
      default:
        return null;
    }
  }
  getCategoryBasedToneAdjustment(category) {
    switch (category.toLowerCase()) {
      case "family":
        return "Use warm, familiar tone";
      case "friend":
        return "Use casual, friendly tone";
      case "colleague":
        return "Use professional tone";
      case "acquaintance":
        return "Use polite, neutral tone";
      default:
        return null;
    }
  }
  extractTopics(message1, message2) {
    const text = `${message1} ${message2}`.toLowerCase();
    const topics = [];
    const topicKeywords = [
      "work",
      "job",
      "career",
      "business",
      "money",
      "finance",
      "family",
      "home",
      "house",
      "apartment",
      "health",
      "doctor",
      "hospital",
      "medicine",
      "food",
      "restaurant",
      "cooking",
      "recipe",
      "travel",
      "vacation",
      "trip",
      "hotel",
      "technology",
      "computer",
      "phone",
      "internet"
    ];
    for (const keyword of topicKeywords) {
      if (text.includes(keyword) && !topics.includes(keyword)) {
        topics.push(keyword);
      }
    }
    return topics.slice(0, 5);
  }
  calculateSentimentTrend(_history) {
    return "stable";
  }
}
const personalContextService = PersonalContextService.getInstance();
function registerIpcHandlers(whatsappClient) {
  electron.ipcMain.handle(IPC_CHANNELS.START_BOT, async () => {
    try {
      await whatsappClient.start();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.STOP_BOT, async () => {
    try {
      await whatsappClient.stop();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_STATUS, () => {
    return {
      success: true,
      data: {
        status: whatsappClient.getStatus(),
        isRunning: whatsappClient.getStatus() === "connected"
      }
    };
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_QR, () => {
    return { success: true, data: whatsappClient.getQRCode() };
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, async () => {
    try {
      const settings = await getSettings();
      return { success: true, data: settings };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.SAVE_SETTINGS, async (_, settings) => {
    try {
      const validated = SettingsSchema.partial().parse(settings);
      const updated = await saveSettings(validated);
      return { success: true, data: updated };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.UPLOAD_DOCUMENT, async () => {
    try {
      const result = await electron.dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [
          { name: "Documents", extensions: ["pdf", "txt", "md"] }
        ]
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, error: "No file selected" };
      }
      const filePath = result.filePaths[0];
      const fileName = filePath.split(/[/\\]/).pop() || "unknown";
      const ext = fileName.split(".").pop()?.toLowerCase();
      const doc = await indexDocument(filePath, fileName, ext);
      if (doc) {
        return { success: true, data: doc };
      }
      return { success: false, error: "Failed to index document" };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DELETE_DOCUMENT, async (_, documentId) => {
    try {
      const deleted = await deleteDocument(documentId);
      return { success: deleted };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_DOCUMENTS, async () => {
    try {
      const docs = await getDocuments();
      return { success: true, data: docs };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.REINDEX_DOCUMENT, async (_, documentId) => {
    try {
      const success = await reindexDocument(documentId);
      return { success };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_DRAFTS, async () => {
    try {
      const drafts = await whatsappClient.getDrafts();
      return { success: true, data: drafts };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.SEND_DRAFT, async (_, draftId, editedText) => {
    try {
      const sent = await whatsappClient.sendDraft(draftId, editedText);
      return { success: sent };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DISCARD_DRAFT, async (_, draftId) => {
    try {
      const discarded = await whatsappClient.discardDraft(draftId);
      return { success: discarded };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.EDIT_DRAFT, async (_, draftId, newText) => {
    try {
      const edited = await whatsappClient.editDraft(draftId, newText);
      return { success: edited };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.VALIDATE_LICENSE, async (_, licenseKey) => {
    try {
      const valid = await validateLicenseKey(licenseKey);
      return { success: true, data: valid };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_LICENSE_STATUS, async () => {
    try {
      const valid = await getLicenseStatus();
      return { success: true, data: valid };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_LOGS, () => {
    return { success: true, data: getLogs() };
  });
  electron.ipcMain.handle(IPC_CHANNELS.EXPORT_LOGS, async () => {
    try {
      const result = await electron.dialog.showSaveDialog({
        defaultPath: `jstarreplybot_logs_${Date.now()}.log`,
        filters: [{ name: "Log Files", extensions: ["log", "txt"] }]
      });
      if (result.canceled || !result.filePath) {
        return { success: false, error: "No file selected" };
      }
      const { writeFile } = await import("fs/promises");
      await writeFile(result.filePath, exportLogs());
      return { success: true, data: result.filePath };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  console.log("Registering Catalog handlers for:", IPC_CHANNELS.GET_CATALOG, IPC_CHANNELS.ADD_PRODUCT);
  electron.ipcMain.handle(IPC_CHANNELS.GET_CATALOG, async () => {
    try {
      const catalog = await getCatalog();
      return { success: true, data: catalog };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.ADD_PRODUCT, async (_, item) => {
    try {
      await addCatalogItem(item);
      indexCatalogItem(item).catch(console.error);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.UPDATE_PRODUCT, async (_, { id, updates }) => {
    try {
      await updateCatalogItem(id, updates);
      const shouldReindex = updates.name || updates.description || updates.price || updates.tags;
      if (shouldReindex) {
        const catalog = await getCatalog();
        const newItem = catalog.find((i) => i.id === id);
        if (newItem) {
          indexCatalogItem(newItem).catch(console.error);
        }
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DELETE_PRODUCT, async (_, id) => {
    try {
      await deleteCatalogItem$1(id);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_STYLE_PROFILE, async () => {
    try {
      const profile = await styleProfileService.getProfile();
      return { success: true, data: profile };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.UPDATE_STYLE_PROFILE, async (_, updates) => {
    try {
      if (updates.global) {
        await styleProfileService.updateGlobalStyle(updates.global);
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DELETE_STYLE_ITEM, async (_, { type, value }) => {
    try {
      if (type === "vocabulary") {
        await styleProfileService.removeVocabulary(value);
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.FORGET_CONTACT, async (_, contactId) => {
    try {
      const { deleteContactMemory: deleteContactMemory2 } = await Promise.resolve().then(() => conversationMemory_service);
      const success = await deleteContactMemory2(contactId);
      return { success };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.PRUNE_MEMORY, async (_, { contactId, days }) => {
    try {
      const { pruneOldMemory: pruneOldMemory2 } = await Promise.resolve().then(() => conversationMemory_service);
      await pruneOldMemory2(contactId, days);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.EXPORT_MEMORY, async (_, contactId) => {
    try {
      const { exportContactMemory: exportContactMemory2 } = await Promise.resolve().then(() => conversationMemory_service);
      const data = await exportContactMemory2(contactId);
      return { success: true, data };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_STATS, async () => {
    try {
      const stats = await getStats();
      return { success: true, data: stats };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.SEED_DB, async () => {
    try {
      await seedDatabase();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("mood:detect", async (_, message, contactId) => {
    try {
      const result = await moodDetectionService.detectMood(message, contactId);
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("mood:get-profile", async (_, contactId) => {
    try {
      const profile = await moodDetectionService.getMoodProfile(contactId);
      return { success: true, data: profile };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("analytics:get", async () => {
    try {
      const analytics = await analyticsService.getAnalytics();
      return { success: true, data: analytics };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("analytics:track-message", async (_, messageData) => {
    try {
      await analyticsService.trackMessage(
        messageData.messageId,
        messageData.direction,
        messageData.contactId,
        messageData.contactName,
        messageData.messageText,
        messageData.wasAutoReplied,
        messageData.replyText
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("analytics:export", async (_, format) => {
    try {
      const data = await analyticsService.exportAnalytics(format);
      return { success: true, data };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("analytics:clear", async () => {
    try {
      await analyticsService.clearAnalytics();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("context:get", async (_, contactId, contactName, messageText) => {
    try {
      const context = await personalContextService.getPersonalContext(contactId, contactName, messageText);
      return { success: true, data: context };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("context:enrich-prompt", async (_, contactId, contactName, messageText, basePrompt) => {
    try {
      const enrichedPrompt = await personalContextService.enrichPrompt(contactId, contactName, messageText, basePrompt);
      return { success: true, data: enrichedPrompt };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("context:update", async (_, contactId, contactName, messageText, responseText) => {
    try {
      await personalContextService.updatePersonalContext(contactId, contactName, messageText, responseText);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("context:clear-cache", async () => {
    try {
      personalContextService.clearCache();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  const contactManagementService = ContactManagementService.getInstance();
  electron.ipcMain.handle(IPC_CHANNELS.GET_CONTACTS, async () => {
    try {
      const contacts = await contactManagementService.getContacts();
      return { success: true, data: contacts };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.ADD_CONTACT, async (_, contactData) => {
    try {
      const contact = await contactManagementService.addContact(contactData);
      return { success: true, data: contact };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.UPDATE_CONTACT, async (_, { id, updates }) => {
    try {
      const contact = await contactManagementService.updateContact(id, updates);
      return { success: true, data: contact };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DELETE_CONTACT, async (_, id) => {
    try {
      const deleted = await contactManagementService.deleteContact(id);
      return { success: deleted };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.ASSIGN_CONTACT_CATEGORIES, async (_, { contactId, categoryIds }) => {
    try {
      const assigned = await contactManagementService.assignCategories(contactId, categoryIds);
      return { success: assigned };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.SEARCH_CONTACTS, async (_, filter) => {
    try {
      const contacts = await contactManagementService.searchContacts(filter);
      return { success: true, data: contacts };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.IMPORT_CONTACTS, async (_, contacts) => {
    try {
      const result = await contactManagementService.importContacts(contacts);
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.EXPORT_CONTACTS, async () => {
    try {
      const contacts = await contactManagementService.exportContacts();
      return { success: true, data: contacts };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_CONTACT_NOTES, async () => {
    try {
      const notes = await contactManagementService.getContactNotes();
      return { success: true, data: notes };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.ADD_CONTACT_NOTE, async (_, noteData) => {
    try {
      const note = await contactManagementService.addContactNote(noteData);
      return { success: true, data: note };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.UPDATE_CONTACT_NOTE, async (_, { id, updates }) => {
    try {
      const note = await contactManagementService.updateContactNote(id, updates);
      return { success: true, data: note };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.DELETE_CONTACT_NOTE, async (_, id) => {
    try {
      const deleted = await contactManagementService.deleteContactNote(id);
      return { success: deleted };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle(IPC_CHANNELS.GET_CONTACT_NOTES_BY_CONTACT, async (_, contactId) => {
    try {
      const notes = await contactManagementService.getContactNotesByContact(contactId);
      return { success: true, data: notes };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:load-whatsapp", async () => {
    try {
      const result = await contactManagementService.loadWhatsAppContacts();
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:create-test", async () => {
    try {
      const result = await contactManagementService.createTestContacts();
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:get-status", async () => {
    try {
      const status = await contactManagementService.getContactSystemStatus();
      return { success: true, data: status };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:get-debug-info", async (_, contactId) => {
    try {
      const debugInfo = await contactManagementService.getContactDebugInfo(contactId);
      return { success: true, data: debugInfo };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:clear-all", async () => {
    try {
      const cleared = await contactManagementService.clearAllContacts();
      return { success: cleared };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
  electron.ipcMain.handle("contacts:get-stats", async () => {
    try {
      const stats = await contactManagementService.getContactStats();
      return { success: true, data: stats };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });
}
let google$1 = null;
function getGoogle$1() {
  if (!google$1) {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
    if (!apiKey) {
      log("WARN", "No GEMINI_API_KEY found (Local Dev). Multimodal features may fail if not licensed.");
    }
    google$1 = google$2.createGoogleGenerativeAI({ apiKey });
  }
  return google$1;
}
function getAttachmentLabel(mode) {
  switch (mode) {
    case "audio":
      return "Voice note or audio clip";
    case "video":
      return "Video attachment";
    case "sticker":
      return "Sticker attachment";
    case "image":
    default:
      return "Image attachment";
  }
}
function sanitizeMediaType(mimeType) {
  return (mimeType.split(";")[0] || mimeType).trim();
}
function createMultimodalAttachment(mode, base64Data, mimeType) {
  return {
    mode,
    data: base64Data,
    mediaType: sanitizeMediaType(mimeType),
    label: getAttachmentLabel(mode)
  };
}
function toUserContentPart(attachment) {
  return {
    type: "file",
    data: attachment.data,
    mediaType: attachment.mediaType
  };
}
function buildMultimodalUserContent(prompt, attachments) {
  const content = [{ type: "text", text: prompt }];
  attachments.forEach((attachment, index2) => {
    content.push({
      type: "text",
      text: `Attachment ${index2 + 1}: ${attachment.label}`
    });
    content.push(toUserContentPart(attachment));
  });
  return content;
}
async function analyzeMedia(mode, base64Data, mimeType) {
  try {
    const settings = await getSettings();
    const { licenseKey, licenseStatus } = settings;
    const attachment = createMultimodalAttachment(mode, base64Data, mimeType);
    let prompt = "";
    if (mode === "audio") {
      prompt = "Transcribe this audio message exactly as spoken. If it contains a question or request, summarize the intent at the end in brackets [Intent: ...].";
    } else if (mode === "video") {
      prompt = "Describe this video. If there is speech, transcribe it. If there is visual action, describe it naturally.";
    } else if (mode === "sticker") {
      prompt = `Analyze this sticker for conversational context. This may be an ANIMATED sticker (like a GIF).

First, identify the STICKER TYPE:
- REACTION: An emotional reaction sticker (expressing laughter, shock, approval, etc.)
- MEME: A meme-based sticker shared for humor
- CHARACTER: A character/mascot sticker expressing something specific
- CUSTOM: A custom/personalized sticker
- OTHER: Anything else

Then provide:
1. [TYPE]: One of the above
2. [EMOTION]: What emotion or reaction is this sticker conveying? (e.g., "laughing hard", "shocked", "approval", "sarcasm")
3. [INTENT]: Why was this sent? (e.g., "reacting to something funny", "expressing agreement", "being playful")

If it's animated, describe what the animation shows (e.g., "character laughing and falling over").
Be concise. Focus on the EMOTIONAL INTENT, not the literal visual description.`;
    } else {
      prompt = `Analyze this image for conversational context. Your task is to help me respond appropriately in a chat.

First, identify the IMAGE TYPE:
- MEME: A joke/relatable image shared for humor or mood (e.g., reaction images, funny screenshots, relatable content)
- PRODUCT: A product photo or screenshot (e.g., someone asking about an item)
- SCREENSHOT: A screenshot of text/conversation/app
- SELFIE: A personal photo
- OTHER: Anything else

Then provide:
1. [TYPE]: One of the above
2. [INTENT]: Why was this shared? (e.g., "sharing a joke", "asking about availability", "showing off")
3. [CONTEXT]: If it's a meme/joke, what's the humor? If it's a product, what is it? If there's text, transcribe it.

Be concise. Focus on INTENT over literal visual description.`;
    }
    const content = buildMultimodalUserContent(prompt, [attachment]);
    log("DEBUG", `[Multimodal] Sending payload: ${attachment.mediaType} (${base64Data.length} chars)`);
    let output = "";
    if (licenseStatus === "active" && licenseKey) {
      log("INFO", "[Multimodal] Using Gatekeeper (Licensed) via fetch");
      const GATEKEEPER_URL = process.env.GATEKEEPER_URL || "http://127.0.0.1:3000/api";
      try {
        const response = await fetch(`${GATEKEEPER_URL}/chat`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${licenseKey}`
          },
          body: JSON.stringify({
            model: "gemini-2.5-flash-lite",
            messages: [
              { role: "user", content }
            ]
          })
        });
        if (!response.ok) {
          const errorText = await response.text();
          log("ERROR", `[Multimodal] Gatekeeper request failed: ${response.status} - ${errorText}`);
          throw new Error(`Gatekeeper Error: ${response.status}`);
        }
        const data = await response.json();
        output = data.text || "";
      } catch (gkError) {
        log("ERROR", `[Multimodal] Gatekeeper call failed: ${gkError}. Falling back to local Google.`);
        const googleProvider = getGoogle$1();
        if (!googleProvider) {
          log("WARN", "Google AI provider not initialized for local fallback");
          return null;
        }
        const result = await ai.generateText({
          model: googleProvider("gemini-2.5-flash-lite"),
          messages: [{ role: "user", content }]
        });
        output = result.text;
      }
    } else {
      const googleProvider = getGoogle$1();
      if (!googleProvider) {
        log("WARN", "Google AI provider not initialized for local fallback");
        return null;
      }
      const result = await ai.generateText({
        model: googleProvider("gemini-2.5-flash-lite"),
        messages: [{ role: "user", content }]
      });
      output = result.text;
    }
    log("AI", `[Multimodal] ${mode.toUpperCase()} Analysis Result:
${output}`);
    return output;
  } catch (error) {
    log("ERROR", `Multimodal analysis failed (${mode}): ${error}`);
    return null;
  }
}
let groq = null;
let google = null;
const DEFAULT_TEXT_MODEL = "moonshotai/kimi-k2-instruct-0905";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_GEMINI_MULTIMODAL_MODEL = "gemini-2.5-flash-lite";
const multimodalReplySchema = zod.z.object({
  reply: zod.z.string(),
  memoryRecord: zod.z.string().optional().default("")
});
function getGroq() {
  if (!groq) {
    const apiKey = process.env.GROQ_API_KEY || "";
    if (!apiKey) {
      log("WARN", "No GROQ_API_KEY found in .env.local");
    } else {
      log("INFO", `Groq API key loaded (${apiKey.substring(0, 8)}...)`);
    }
    groq = groq$1.createGroq({ apiKey });
  }
  return groq;
}
function getGoogle() {
  if (!google) {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || "";
    if (!apiKey) {
      log("WARN", "No GEMINI_API_KEY found in .env.local");
    } else {
      log("INFO", `Gemini API key loaded (${apiKey.substring(0, 8)}...)`);
    }
    google = google$2.createGoogleGenerativeAI({ apiKey });
  }
  return google;
}
function extractJsonObject$1(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  return text.slice(start, end + 1);
}
async function generateTextOnly(systemPrompt, userPrompt, conversationHistory) {
  const settings = await getSettings();
  const { licenseKey, licenseStatus } = settings;
  const messages = [
    { role: "system", content: systemPrompt }
  ];
  if (conversationHistory && conversationHistory.length > 0) {
    for (const msg of conversationHistory) {
      messages.push({ role: msg.role, content: msg.content });
    }
  } else {
    messages.push({ role: "user", content: userPrompt });
  }
  if (licenseStatus === "active" && licenseKey) {
    const gatekeeperUrl = process.env.GATEKEEPER_URL || "http://127.0.0.1:3000/api";
    try {
      const response = await fetch(`${gatekeeperUrl}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${licenseKey}`
        },
        body: JSON.stringify({
          model: DEFAULT_TEXT_MODEL,
          messages,
          temperature: 0.75
        })
      });
      if (!response.ok) {
        const errorText = await response.text();
        log("ERROR", `Gatekeeper request failed: ${response.status} - ${errorText}`);
        throw new Error(`Gatekeeper Error: ${response.status}`);
      }
      const data = await response.json();
      return data.text || "";
    } catch (error) {
      log("ERROR", `Gatekeeper call failed: ${error}. Falling back to local Groq.`);
    }
  }
  const aiMessages = conversationHistory && conversationHistory.length > 0 ? conversationHistory.map((m) => ({ role: m.role, content: m.content })) : [{ role: "user", content: userPrompt }];
  const result = await ai.generateText({
    model: getGroq()(DEFAULT_GROQ_MODEL),
    system: systemPrompt,
    messages: aiMessages,
    temperature: 0.75
  });
  return result.text;
}
function buildMultimodalReplyPrompt(userPrompt) {
  return [
    "Return strict JSON only.",
    '{"reply":"string","memoryRecord":"string"}',
    "reply: the exact WhatsApp reply to send next.",
    "memoryRecord: a concise memory for future turns based on the current attachment(s).",
    'Use "person sent ..." phrasing. Never say "customer sent".',
    "Include only durable conversational context that will matter later.",
    "If the attachment has speech, include the important meaning of what the person said.",
    "If the attachment is an image, sticker, or video, describe only the relevant context and intent.",
    "Keep memoryRecord under 35 words when possible.",
    "If there is nothing worth remembering, return an empty string for memoryRecord.",
    userPrompt.trim() ? `Current text or caption from the person:
${userPrompt}` : "There is no text or caption from the person. Base the reply and memory on the attached media."
  ].join("\n\n");
}
async function generateGeminiMultimodalRaw(systemPrompt, userPrompt, attachments, conversationHistory) {
  const settings = await getSettings();
  const { licenseKey, licenseStatus } = settings;
  const gatekeeperUrl = process.env.GATEKEEPER_URL || "http://127.0.0.1:3000/api";
  const promptText = buildMultimodalReplyPrompt(userPrompt);
  const messages = [{ role: "system", content: systemPrompt }];
  if (conversationHistory && conversationHistory.length > 0) {
    messages.push(
      ...conversationHistory.slice(0, -1).map((message) => ({
        role: message.role,
        content: message.content
      }))
    );
  }
  messages.push({
    role: "user",
    content: buildMultimodalUserContent(promptText, attachments)
  });
  if (licenseStatus === "active" && licenseKey) {
    try {
      const response = await fetch(`${gatekeeperUrl}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${licenseKey}`
        },
        body: JSON.stringify({
          model: DEFAULT_GEMINI_MULTIMODAL_MODEL,
          messages
        })
      });
      if (!response.ok) {
        const errorText = await response.text();
        log("ERROR", `Gatekeeper multimodal request failed: ${response.status} - ${errorText}`);
        throw new Error(`Gatekeeper Error: ${response.status}`);
      }
      const data = await response.json();
      return data.text || "";
    } catch (error) {
      log("ERROR", `Gatekeeper multimodal call failed: ${error}. Falling back to local Gemini.`);
    }
  }
  const result = await ai.generateText({
    model: getGoogle()(DEFAULT_GEMINI_MULTIMODAL_MODEL),
    messages
  });
  return result.text;
}
async function generateMultimodalReplyPackage(systemPrompt, userPrompt, attachments, conversationHistory) {
  const rawText = await generateGeminiMultimodalRaw(
    systemPrompt,
    userPrompt,
    attachments,
    conversationHistory
  );
  const jsonText = extractJsonObject$1(rawText);
  if (!jsonText) {
    return {
      reply: rawText.trim(),
      memoryRecord: ""
    };
  }
  try {
    const parsed = multimodalReplySchema.parse(JSON.parse(jsonText));
    return {
      reply: parsed.reply.trim(),
      memoryRecord: parsed.memoryRecord.trim()
    };
  } catch (error) {
    log("WARN", `Failed to parse multimodal reply package JSON: ${error}`);
    return {
      reply: rawText.trim(),
      memoryRecord: ""
    };
  }
}
async function generateModelText(systemPrompt, userPrompt, options = {}) {
  const attachments = options.multimodalAttachments || [];
  if (attachments.length > 0) {
    const result = await generateMultimodalReplyPackage(
      systemPrompt,
      userPrompt,
      attachments,
      options.conversationHistory
    );
    return result.reply;
  }
  return generateTextOnly(systemPrompt, userPrompt, options.conversationHistory);
}
function normalizeAIReplyRequest(request) {
  return {
    systemPrompt: "",
    history: [],
    memoryHints: [],
    multimodalContext: "",
    multimodalAttachments: [],
    ownerReplyHistory: [],
    deliveryMode: "auto_reply",
    ...request
  };
}
function countWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
function hasExplicitQuestion(text) {
  const trimmed = text.trim().toLowerCase();
  if (!trimmed) {
    return false;
  }
  return trimmed.includes("?") || /^(what|why|how|when|where|who|which|did|do|does|can|could|would|will|are|is|am|was|were|should)\b/.test(trimmed);
}
function isTransactionalOrRequest(text) {
  const lowerText = text.toLowerCase();
  return /(price|cost|how much|available|stock|order|buy|purchase|send|share|help|need|want|looking for|tell me|explain|where|when|can you|could you|would you|please)/.test(lowerText);
}
function hasOpinionOrStance(text) {
  const opinionWords = [
    "mad",
    "crazy",
    "wild",
    "sad",
    "bad",
    "good",
    "love",
    "hate",
    "true",
    "false",
    "real",
    "fake",
    "unrealistic",
    "terrible",
    "amazing",
    "beautiful",
    "ugly",
    "wrong",
    "right",
    "stupid",
    "smart",
    "funny",
    "scary",
    "annoying",
    "ridiculous",
    "disgusting",
    "people",
    "always",
    "never",
    "everyone",
    "nobody",
    "think",
    "agree",
    "disagree",
    "wish",
    "hope",
    "feel",
    "believe"
  ];
  return opinionWords.some((word) => {
    const regex = new RegExp(`\\b${word}\\b`, "i");
    return regex.test(text);
  });
}
function getReplyMode(userMessage, sentiment, ownerReplyHistory) {
  const lowerText = userMessage.toLowerCase().trim();
  if (!lowerText || sentiment !== "low") {
    return "full";
  }
  if (hasExplicitQuestion(lowerText) || isTransactionalOrRequest(lowerText)) {
    return "full";
  }
  if (hasOpinionOrStance(lowerText)) {
    return ownerReplyHistory.length > 0 ? "conversational" : "full";
  }
  const wordCount = countWords(lowerText);
  const pureReactions = [
    "lol",
    "loll",
    "lmao",
    "lmfao",
    "haha",
    "hehe",
    "hihi",
    "ok",
    "okay",
    "k",
    "kk",
    "alright",
    "aight",
    "oh",
    "ohh",
    "ohhh",
    "hmm",
    "hmmm",
    "ah",
    "ahh",
    "nice",
    "cool",
    "bet",
    "wow",
    "omg",
    "damn",
    "sheesh",
    "fr",
    "ikr",
    "smh",
    "nah"
  ];
  if (wordCount <= 2) {
    const words = lowerText.replace(/[^\w\s]/g, "").split(/\s+/).filter(Boolean);
    const allReactions = words.every((w) => pureReactions.includes(w));
    if (allReactions) return "short_ack";
  }
  if (wordCount <= 6 && ownerReplyHistory.length > 0) {
    return "conversational";
  }
  if (wordCount <= 3) {
    return "short_ack";
  }
  return "full";
}
function isOverreachingForShortAck(reply) {
  const trimmed = reply.trim();
  if (!trimmed) {
    return true;
  }
  const sentenceCount = trimmed.split(/[.!?]+/).map((segment) => segment.trim()).filter(Boolean).length;
  return hasExplicitQuestion(trimmed) || countWords(trimmed) > 8 || sentenceCount > 1;
}
function normalizeForReuseCheck(text) {
  return text.toLowerCase().replace(/\[[^\]]+\]/g, " ").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
}
function isTooSimilarToPriorReply(reply, priorReplies) {
  if (countWords(reply) < 3) {
    return false;
  }
  const normalizedReply = normalizeForReuseCheck(reply);
  if (!normalizedReply) {
    return false;
  }
  return priorReplies.some((priorReply) => {
    const normalizedPrior = normalizeForReuseCheck(priorReply);
    if (!normalizedPrior || normalizedPrior.length < 8) {
      return false;
    }
    return normalizedReply === normalizedPrior || normalizedReply.includes(normalizedPrior) || normalizedPrior.includes(normalizedReply);
  });
}
async function rewriteAsShortAcknowledgement(fullSystemPrompt, userMessage, originalReply) {
  const rewriteSystemPrompt = [
    fullSystemPrompt,
    `
SHORT ACKNOWLEDGEMENT REWRITE:
- The incoming message only needs a brief natural reaction.
- Return one short text message the owner could send next.
- Use 2 to 6 words.
- No questions.
- No explanations.
- No advice.
- No new topic.
- No quotation marks.
- Examples:
  - Incoming: "lol fr" -> Reply: "fr 😂"
  - Incoming: "that's wild" -> Reply: "no cap"
  - Incoming: "haha okay" -> Reply: "bet 😂"
`
  ].join("\n");
  const rewriteUserPrompt = [
    `Incoming message: ${userMessage}`,
    `Overreaching draft: ${originalReply}`,
    "Rewrite it as a short acknowledgement."
  ].join("\n");
  const rewritten = (await generateModelText(rewriteSystemPrompt, rewriteUserPrompt)).trim();
  return rewritten || originalReply;
}
async function rewriteAsFreshReply(fullSystemPrompt, userMessage, originalReply, priorReplies) {
  const rewriteSystemPrompt = [
    fullSystemPrompt,
    `
FRESH REPLY REWRITE:
- The draft below repeats or continues one of the owner's earlier replies too closely.
- Write a fresh reply to the latest incoming message.
- Match tone and brevity, but not wording.
- Do not repeat, quote, or lightly paraphrase any prior owner reply.
- Respond to the latest incoming message first.
`
  ].join("\n");
  const rewriteUserPrompt = [
    `Latest incoming message: ${userMessage}`,
    `Draft that is too similar to an earlier reply: ${originalReply}`,
    `Prior owner replies to avoid reusing:
${priorReplies.slice(0, 6).map((reply) => `- ${reply}`).join("\n")}`,
    "Rewrite the draft so it feels natural and new."
  ].join("\n");
  const rewritten = (await generateModelText(rewriteSystemPrompt, rewriteUserPrompt)).trim();
  return rewritten || originalReply;
}
function buildStyleBlock(styleContext, judgeResult) {
  const styleLines = [];
  if (styleContext) {
    styleLines.push(`Vocabulary you may reuse if natural: ${styleContext.vocabulary.join(", ") || "None"}`);
    styleLines.push(`Sentence style: ${styleContext.patterns.sentenceStyle}`);
    styleLines.push(`Emoji usage: ${styleContext.patterns.emojiUsage}`);
    styleLines.push(`Drop final period: ${styleContext.patterns.endsWithPeriod ? "no" : "yes"}`);
    styleLines.push(`Known banned phrases: ${styleContext.bannedPhrases.join(", ") || "None"}`);
    if (styleContext.sampleMessages.length > 0) {
      styleLines.push("Grounding samples:");
      styleLines.push(...styleContext.sampleMessages.slice(0, 5).map((message) => `- ${message}`));
    }
  }
  if (judgeResult) {
    styleLines.push(`Judge-approved cues to mirror: ${judgeResult.styleCuesToMirror.join(", ") || "None"}`);
    styleLines.push(`Judge-approved cliches to avoid: ${judgeResult.clichesToAvoid.join(", ") || "None"}`);
  }
  if (styleLines.length === 0) {
    return "";
  }
  return `
--- STYLE PROFILE ---
${styleLines.join("\n")}
--- END STYLE PROFILE ---
`;
}
async function generateAIReply(request) {
  const normalizedRequest = normalizeAIReplyRequest(request);
  const {
    userMessage,
    systemPrompt,
    history,
    memoryHints,
    multimodalContext,
    multimodalAttachments,
    styleContext,
    judgeResult,
    threadState,
    ownerReplyHistory,
    deliveryMode
  } = normalizedRequest;
  if (threadState.status === "paused" || threadState.status === "dead") {
    return null;
  }
  try {
    const [context, settings, catalog] = await Promise.all([
      retrieveContext(userMessage),
      getSettings(),
      getCatalog()
    ]);
    const sentiment = detectSentiment(userMessage);
    const replyMode = getReplyMode(userMessage, sentiment, ownerReplyHistory);
    const { botName, currency, edition } = settings;
    const profile = settings.businessProfile;
    const styleBlock = buildStyleBlock(styleContext, judgeResult);
    const catalogBlock = catalog.length > 0 ? `
--- PRODUCT CATALOG ---
${catalog.map((c) => `- ${c.name} (${currency}${c.price.toLocaleString()}): ${c.inStock ? "In Stock" : "Out of Stock"}`).join("\n")}
--- END PRODUCT CATALOG ---
` : "";
    const contextBlock = context.length > 0 ? `
--- KNOWLEDGE ---
${context.join("\n\n")}
--- END KNOWLEDGE ---
` : "";
    const memoryHintsBlock = memoryHints.length > 0 ? `
--- RELEVANT EARLIER CONTEXT ---
${memoryHints.map((hint) => `- ${hint}`).join("\n")}
Use this only as background context when helpful. Do not quote it or continue it as if it were the latest turn.
--- END RELEVANT EARLIER CONTEXT ---
` : "";
    const ownerHistoryBlock = ownerReplyHistory.length > 0 ? `
--- RECENT OWNER STYLE REFERENCES ---
${ownerReplyHistory.slice(0, 5).map((message) => `- ${message}`).join("\n")}
Use these only to calibrate tone, brevity, and vocabulary. Do not repeat them verbatim, continue an old thought, or reuse the same line.
--- END RECENT OWNER STYLE REFERENCES ---
` : "";
    const multimodalBlock = multimodalContext ? `
--- MEDIA CONTEXT ---
${multimodalContext}
--- END MEDIA CONTEXT ---
` : "";
    const judgeBlock = `
--- JUDGE OUTPUT ---
Primary mood: ${judgeResult.primaryMood}
Mood confidence: ${judgeResult.moodConfidence.toFixed(2)}
Session state: ${judgeResult.sessionState}
Continuity reason: ${judgeResult.continuityReason}
Tone guidance: ${judgeResult.toneGuidance}
Should auto reply: ${judgeResult.shouldAutoReply ? "yes" : "no"}
Should create draft: ${judgeResult.shouldCreateDraft ? "yes" : "no"}
Should pause thread: ${judgeResult.shouldPauseThread ? "yes" : "no"}
Handover reason: ${judgeResult.handoverReason || "None"}
--- END JUDGE OUTPUT ---
`;
    const identityMode = settings.identity?.mode || "assistant";
    const customInstructions = settings.identity?.customInstructions || "";
    const profileBlock = `
Industry: ${profile.industry || "General"}
Target Audience: ${profile.targetAudience || "General"}
Tone: ${profile.tone}
Description: ${profile.description || "None"}
`;
    const baseIdentityPrompt = identityMode === "me" ? `
You are the owner of this WhatsApp account.
Write like the owner would naturally text in this chat.
Do not present yourself as an AI.
Respond to the latest incoming message first.
Use past owner messages only as style reference, never as lines to repeat.
` : `
You are ${botName}, a helpful AI assistant working for ${profile.name || "the owner"}.
${profileBlock}
Identify yourself as an assistant only if asked.
`;
    const deliveryBlock = deliveryMode === "draft" ? `
This output is a DRAFT for the owner to review manually.
Write a reply the owner could plausibly send next.
Do not mention uncertainty, drafting, or internal rules.
` : `
This output will be sent automatically if it passes runtime checks.
`;
    let situationalGuidanceBlock = "";
    if (replyMode === "short_ack") {
      situationalGuidanceBlock = `
MINIMAL REACTION MODE:
- This is a standalone reaction with no real content to engage with.
- Reply with 1-4 words maximum. A reaction, not a conversation.
- No questions. No new topics. No advice.
- Examples: "lol", "fr", "😂", "bet"
`;
    } else if (replyMode === "conversational") {
      situationalGuidanceBlock = `
CONVERSATIONAL MODE:
- This is casual mid-conversation banter.
- Reply naturally like a friend would - 1 to 2 sentences max.
- Match the owner's tone and brevity, not the exact wording of any earlier reply.
- Add a fresh reaction or take. Do not just agree, echo, or continue an unfinished earlier line.
- Focus on the latest incoming message, then keep the thread moving naturally.
- Do not end with a question unless the contact asked a question or explicitly requested help.
- No assistant-speak. No motivational quotes. No over-explaining.
`;
    } else {
      situationalGuidanceBlock = `
FULL REPLY MODE:
- This message needs a substantive reply.
- Answer the contact's topic directly and clearly.
- Match the contact's message length proportionally.
- Use 1 to 3 sentences unless the topic genuinely requires more.
- If product catalog or knowledge context matches, use it. Otherwise rely on conversation context.
- Do not end with a question unless the contact asked a question or explicitly requested help.
`;
    }
    const fullSystemPrompt = [
      baseIdentityPrompt,
      customInstructions ? `
--- CUSTOM RULES ---
${customInstructions}
--- END CUSTOM RULES ---
` : "",
      systemPrompt,
      styleBlock,
      judgeBlock,
      deliveryBlock,
      catalogBlock,
      contextBlock,
      memoryHintsBlock,
      ownerHistoryBlock,
      multimodalBlock,
      situationalGuidanceBlock,
      `
FINAL RULES:
1. Produce only the reply text. Nothing else.
2. No canned assistant phrases. Avoid "How can I help?", "I understand how you feel", "Thanks for reaching out", and similar boilerplate.
3. No fake empathy. No motivational padding. Be human, direct, and grounded.
4. Follow the latest incoming message first. Earlier replies are context, not templates.
5. Match tone and brevity from prior owner replies, but never reuse a whole line or lightly paraphrase one.
6. If session state is fresh_day, a light opener is allowed, but keep it brief.
7. Match the LENGTH of the contact's message. Short message → short reply. Long message → proportionate reply.
8. Use ${currency} for prices.
9. Do NOT parrot or echo the contact's exact words back to them. Say something original that adds to the conversation.
10. Do NOT end with a question unless the contact asked a question or explicitly requested help.
11. Never continue an older owner message as if it were the next line in the thread.
`
    ].join("\n");
    const conversationMessages = buildConversationMessages(history, userMessage);
    let mediaMemory = "";
    let cleanedResponse = "";
    if (multimodalAttachments.length > 0) {
      const multimodalResult = await generateMultimodalReplyPackage(
        fullSystemPrompt,
        userMessage,
        multimodalAttachments,
        conversationMessages
      );
      cleanedResponse = multimodalResult.reply.trim();
      mediaMemory = multimodalResult.memoryRecord.trim();
    } else {
      const textResponse = await generateModelText(fullSystemPrompt, userMessage, {
        conversationHistory: conversationMessages
      });
      cleanedResponse = textResponse.trim();
    }
    if (replyMode === "short_ack" && isOverreachingForShortAck(cleanedResponse)) {
      cleanedResponse = await rewriteAsShortAcknowledgement(fullSystemPrompt, userMessage, cleanedResponse);
    }
    const priorReplyCandidates = [
      ...history.filter((item) => item.role === "model").map((item) => item.content),
      ...ownerReplyHistory
    ];
    if (isTooSimilarToPriorReply(cleanedResponse, priorReplyCandidates)) {
      cleanedResponse = await rewriteAsFreshReply(
        fullSystemPrompt,
        userMessage,
        cleanedResponse,
        priorReplyCandidates
      );
    }
    cleanedResponse = cleanedResponse.trim();
    if (!cleanedResponse) {
      return null;
    }
    const productIntent = detectProductIntent(userMessage);
    if (edition === "personal" && normalizedRequest.contactId) {
      log("AI", `Generated ${deliveryMode} reply (mode: ${replyMode}) for ${normalizedRequest.contactId} (sentiment: ${sentiment}, product: ${productIntent || "none"})`);
    } else {
      log("AI", `Generated ${deliveryMode} reply (mode: ${replyMode}) (sentiment: ${sentiment}, product: ${productIntent || "none"})`);
    }
    return {
      text: cleanedResponse,
      sentiment,
      productIntent,
      mediaMemory
    };
  } catch (error) {
    log("ERROR", `AI generation failed: ${error}`);
    return null;
  }
}
function buildConversationMessages(history, currentMessage) {
  const messages = [];
  for (const item of history.slice(-10)) {
    messages.push({
      role: item.role === "user" ? "user" : "assistant",
      content: item.content
    });
  }
  messages.push({ role: "user", content: currentMessage });
  return messages;
}
function detectSentiment(text) {
  const lowerText = text.toLowerCase();
  const highIndicators = ["urgent", "angry", "frustrated", "terrible", "worst", "hate", "ridiculous", "unacceptable", "immediately", "!!!"];
  const mediumIndicators = ["disappointed", "confused", "waiting", "problem", "issue", "wrong", "late", "delayed"];
  if (highIndicators.some((indicator) => lowerText.includes(indicator))) {
    return "high";
  }
  if (mediumIndicators.some((indicator) => lowerText.includes(indicator))) {
    return "medium";
  }
  return "low";
}
function detectProductIntent(text) {
  const productPatterns = [
    /(?:about|buy|purchase|order|price of|cost of|interested in)\s+(?:the\s+)?(\w+(?:\s+\w+)?)/i,
    /(?:your|the)\s+(\w+(?:\s+\w+)?)\s+(?:product|service|plan|package)/i
  ];
  for (const pattern of productPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return void 0;
}
class SmartQueueService {
  buffers = /* @__PURE__ */ new Map();
  // 10 seconds debounce - allows user to type multiple valid messages
  DEBOUNCE_MS = 1e4;
  broadcast;
  constructor(broadcast) {
    this.broadcast = broadcast;
  }
  setBroadcast(fn) {
    this.broadcast = fn;
  }
  /**
   * Enqueue a message for a specific contact.
   * Starts or resets the debounce timer.
   */
  enqueue(contactId, message, onProcess) {
    const existing = this.buffers.get(contactId);
    const now = Date.now();
    const contactName = message._data?.notifyName || contactId.replace("@c.us", "");
    if (existing) {
      clearTimeout(existing.timer);
      existing.messages.push(message);
      log("DEBUG", `[SmartQueue] Buffering message for ${contactName} (${existing.messages.length} pending)`);
      existing.timer = setTimeout(() => {
        this.processBuffer(contactId, onProcess);
      }, this.DEBOUNCE_MS);
    } else {
      log("DEBUG", `[SmartQueue] Starting new buffer for ${contactName}`);
      const timer = setTimeout(() => {
        this.processBuffer(contactId, onProcess);
      }, this.DEBOUNCE_MS);
      this.buffers.set(contactId, {
        timer,
        messages: [message],
        startTime: now,
        onProcess,
        ownerPaused: false
      });
    }
    this.emitQueueUpdate();
  }
  /**
   * Remove a specific message from the queue (e.g. if it was revoked/deleted)
   */
  removeMessage(contactId, messageId) {
    const item = this.buffers.get(contactId);
    if (!item) return;
    const originalCount = item.messages.length;
    item.messages = item.messages.filter((m) => m.id._serialized !== messageId);
    if (item.messages.length !== originalCount) {
      log("INFO", `[SmartQueue] Removed revoked message ${messageId} from ${contactId} buffer`);
      if (item.messages.length === 0) {
        clearTimeout(item.timer);
        this.buffers.delete(contactId);
        log("DEBUG", `[SmartQueue] Empty buffer for ${contactId} removed`);
      }
      this.emitQueueUpdate();
    }
  }
  /**
   * Pause the queue for a specific contact because the owner is typing.
   * Extends the debounce timer to give the owner time to finish.
   */
  pauseForOwner(contactId, extraDelayMs = 15e3) {
    const item = this.buffers.get(contactId);
    if (!item) {
      log("DEBUG", `[SmartQueue] No pending buffer for ${contactId} to pause`);
      return;
    }
    clearTimeout(item.timer);
    item.ownerPaused = true;
    log("INFO", `[SmartQueue] Pausing buffer for ${contactId} - owner is typing (+${extraDelayMs}ms)`);
    if (item.onProcess) {
      item.timer = setTimeout(() => {
        this.processBuffer(contactId, item.onProcess);
      }, extraDelayMs);
    }
    this.emitQueueUpdate();
  }
  /**
   * Check if there's a pending buffer for a contact.
   */
  hasPendingBuffer(contactId) {
    return this.buffers.has(contactId);
  }
  /**
   * Check if a buffer was paused for owner interception.
   */
  isOwnerPaused(contactId) {
    const item = this.buffers.get(contactId);
    return item?.ownerPaused ?? false;
  }
  async processBuffer(contactId, callback) {
    const item = this.buffers.get(contactId);
    if (!item) return;
    this.buffers.delete(contactId);
    this.emitQueueUpdate();
    log("INFO", `[SmartQueue] Processing batch of ${item.messages.length} messages for ${contactId}`);
    try {
      const result = await callback(item.messages);
      if (this.broadcast) {
        const event = {
          contactId,
          contactName: item.messages[0]._data?.notifyName || contactId,
          messageCount: item.messages.length,
          aggregatedPrompt: item.messages.map((m) => m.body).join(" | "),
          reply: result.reply,
          costSaved: (item.messages.length - 1) * 0.05,
          timestamp: Date.now(),
          status: result.status,
          error: result.error
        };
        this.broadcast("queue:on-processed", event);
      }
    } catch (error) {
      log("ERROR", `[SmartQueue] Failed to process batch: ${error}`);
      if (this.broadcast) {
        const event = {
          contactId,
          contactName: item.messages[0]._data?.notifyName || contactId,
          messageCount: item.messages.length,
          aggregatedPrompt: item.messages.map((m) => m.body).join(" | "),
          costSaved: 0,
          timestamp: Date.now(),
          status: "failed",
          error: String(error)
        };
        this.broadcast("queue:on-processed", event);
      }
    }
  }
  emitQueueUpdate() {
    if (!this.broadcast) return;
    const items = Array.from(this.buffers.entries()).map(([id, item]) => {
      const lastMsg = item.messages[item.messages.length - 1];
      if (!lastMsg) return null;
      const bufferItem = {
        contactId: id,
        contactName: lastMsg._data?.notifyName || id.replace("@c.us", ""),
        messageCount: item.messages.length,
        startTime: item.startTime,
        expiresAt: Date.now() + this.DEBOUNCE_MS,
        lastMessagePreview: lastMsg.body.substring(0, 30)
      };
      return bufferItem;
    }).filter((i) => i !== null);
    this.broadcast("queue:on-update", items);
  }
}
let lancedb = null;
let db = null;
const tableCache = /* @__PURE__ */ new Map();
async function initMemoryDB() {
  if (db) return;
  try {
    lancedb = await import("@lancedb/lancedb");
    const userDataPath = electron.app.getPath("userData");
    const memoryPath = path$1.join(userDataPath, "conversation_memory");
    db = await lancedb.connect(memoryPath);
    log("INFO", "Conversation Memory DB initialized");
  } catch (error) {
    log("ERROR", `Failed to initialize Conversation Memory DB: ${error}`);
  }
}
async function getContactTable(contactId) {
  await initMemoryDB();
  if (!db) throw new Error("Memory DB not initialized");
  const sanitizedId = contactId.replace(/[^a-zA-Z0-9]/g, "_");
  const tableName = `chat_${sanitizedId}`;
  if (tableCache.has(tableName)) {
    return tableCache.get(tableName);
  }
  try {
    const table2 = await db.openTable(tableName);
    tableCache.set(tableName, table2);
    return table2;
  } catch {
    return null;
  }
}
async function getEmbedding(text) {
  const { getSettings: getSettings2 } = await Promise.resolve().then(() => db$3);
  const settings = await getSettings2();
  if (!text || text.trim().length === 0) {
    log("WARN", "Skipping embedding for empty text in conversation memory");
    return [];
  }
  if (settings.licenseStatus === "active" && settings.licenseKey) {
    try {
      const baseUrl = process.env.GATEKEEPER_URL || "http://127.0.0.1:3000/api";
      const cleanBase = baseUrl.replace(/\/chat$/, "");
      const GATEKEEPER_EMBED_URL = `${cleanBase}/embed`;
      const response = await fetch(GATEKEEPER_EMBED_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${settings.licenseKey}`
        },
        body: JSON.stringify({ value: text })
      });
      if (response.ok) {
        const data = await response.json();
        return data.embedding;
      }
      log("WARN", `Gatekeeper embed failed (${response.status}), falling back to local key`);
    } catch (error) {
      log("ERROR", `Gatekeeper embed error: ${error}`);
    }
  }
  try {
    return await embedWithGemini(text);
  } catch (error) {
    log("ERROR", `Conversation memory Gemini embed error: ${error}`);
    return [];
  }
}
async function embedMessage(contactId, role, content, mediaContext) {
  try {
    await initMemoryDB();
    if (!db) return false;
    const textToEmbed = mediaContext ? `${content}
[Media: ${mediaContext}]` : content;
    if (!textToEmbed.trim()) {
      log("DEBUG", "Skipping empty message for conversation memory");
      return false;
    }
    const vector = await getEmbedding(textToEmbed);
    if (vector.length === 0) {
      log("WARN", "Failed to generate embedding for conversation memory");
      return false;
    }
    const record = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      contactId,
      role,
      text: content,
      mediaContext: mediaContext || "",
      // Empty string instead of null for LanceDB schema
      vector,
      timestamp: Date.now()
    };
    const sanitizedId = contactId.replace(/[^a-zA-Z0-9]/g, "_");
    const tableName = `chat_${sanitizedId}`;
    let table2 = await getContactTable(contactId);
    if (!table2 && db) {
      table2 = await db.createTable(tableName, [record]);
      tableCache.set(tableName, table2);
      log("INFO", `Created conversation memory table for ${contactId}`);
    } else if (table2) {
      await table2.add([record]);
    }
    log("DEBUG", `Embedded ${role} message for ${contactId} (${content.substring(0, 30)}...)`);
    return true;
  } catch (error) {
    log("ERROR", `Failed to embed message: ${error}`);
    return false;
  }
}
async function recallMemory(contactId, query, topK = 5) {
  try {
    const table2 = await getContactTable(contactId);
    if (!table2) {
      log("DEBUG", `No conversation memory exists for ${contactId}`);
      return [];
    }
    const queryVector = await getEmbedding(query);
    if (queryVector.length === 0) {
      return [];
    }
    const results = await table2.vectorSearch(queryVector).limit(topK).toArray();
    return results.map((r) => ({
      text: r.text,
      role: r.role,
      mediaContext: r.mediaContext,
      timestamp: r.timestamp,
      relevance: r._distance ? 1 / (1 + r._distance) : 0.5
      // Convert distance to similarity
    }));
  } catch (error) {
    log("ERROR", `Failed to recall memory: ${error}`);
    return [];
  }
}
async function getRecentHistory(contactId, limit = 10) {
  try {
    const table2 = await getContactTable(contactId);
    if (!table2) {
      return [];
    }
    const allRecords = await table2.query().limit(limit * 3).toArray();
    const sorted = allRecords.sort((a, b) => b.timestamp - a.timestamp).slice(0, limit);
    return sorted.map((r) => ({
      text: r.text,
      role: r.role,
      mediaContext: r.mediaContext,
      timestamp: r.timestamp,
      relevance: 0
      // Not from semantic search
    }));
  } catch (error) {
    log("ERROR", `Failed to get recent history: ${error}`);
    return [];
  }
}
async function pruneOldMemory(contactId, olderThanDays = 30) {
  try {
    const table2 = await getContactTable(contactId);
    if (!table2) return 0;
    const cutoffTimestamp = Date.now() - olderThanDays * 24 * 60 * 60 * 1e3;
    await table2.delete(`timestamp < ${cutoffTimestamp}`);
    log("INFO", `Pruned old messages for ${contactId} (older than ${olderThanDays} days)`);
    return 1;
  } catch (error) {
    log("ERROR", `Failed to prune memory: ${error}`);
    return 0;
  }
}
async function deleteContactMemory(contactId) {
  try {
    await initMemoryDB();
    if (!db) return false;
    const sanitizedId = contactId.replace(/[^a-zA-Z0-9]/g, "_");
    const tableName = `chat_${sanitizedId}`;
    await db.dropTable(tableName);
    tableCache.delete(tableName);
    log("INFO", `Deleted all conversation memory for ${contactId}`);
    return true;
  } catch (error) {
    log("ERROR", `Failed to delete contact memory: ${error}`);
    return false;
  }
}
async function exportContactMemory(contactId) {
  try {
    const table2 = await getContactTable(contactId);
    if (!table2) return [];
    const allRecords = await table2.query().limit(1e4).toArray();
    return allRecords.map((r) => ({
      id: r.id,
      contactId: r.contactId,
      role: r.role,
      text: r.text,
      mediaContext: r.mediaContext,
      timestamp: r.timestamp,
      vector: []
      // Omit for export
    }));
  } catch (error) {
    log("ERROR", `Failed to export contact memory: ${error}`);
    return [];
  }
}
const conversationMemory_service = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  deleteContactMemory,
  embedMessage,
  exportContactMemory,
  getRecentHistory,
  pruneOldMemory,
  recallMemory
}, Symbol.toStringTag, { value: "Module" }));
const FRESH_DAY_GAP_MS = 12 * 60 * 60 * 1e3;
const OWNER_REPLY_BLOCK_MS = 5 * 60 * 1e3;
const judgeSchema = zod.z.object({
  primaryMood: zod.z.string(),
  moodConfidence: zod.z.number().min(0).max(1),
  sessionState: zod.z.enum(["fresh_day", "continuing", "unresolved"]),
  continuityReason: zod.z.string(),
  toneGuidance: zod.z.string(),
  styleCuesToMirror: zod.z.array(zod.z.string()).nullish().transform((value) => value ?? []),
  clichesToAvoid: zod.z.array(zod.z.string()).nullish().transform((value) => value ?? []),
  shouldAutoReply: zod.z.boolean(),
  shouldCreateDraft: zod.z.boolean(),
  shouldPauseThread: zod.z.boolean(),
  handoverReason: zod.z.string().nullish().transform((value) => value ?? void 0)
});
function normalizeTextList(values, limit = 6) {
  return Array.from(new Set((values || []).map((value) => value.trim()).filter(Boolean))).slice(0, limit);
}
function isDifferentDay(previousTimestamp, currentTimestamp) {
  const previous = new Date(previousTimestamp);
  const current = new Date(currentTimestamp);
  return previous.getFullYear() !== current.getFullYear() || previous.getMonth() !== current.getMonth() || previous.getDate() !== current.getDate();
}
function getOwnerReplyWindowState(input, now) {
  const lastOwnerOutgoingAt = input.rollingState.lastOwnerOutgoingAt;
  const hasRecentOwnerReply = input.ownerReplyHistory.length > 0 && !!lastOwnerOutgoingAt;
  if (!hasRecentOwnerReply || !lastOwnerOutgoingAt) {
    return {
      hasRecentOwnerReply: false,
      contactRepliedAfterOwner: false,
      shouldBlockAutoReply: false
    };
  }
  const contactRepliedAfterOwner = input.currentIncomingAt > lastOwnerOutgoingAt;
  const withinQuietWindow = now - lastOwnerOutgoingAt < OWNER_REPLY_BLOCK_MS;
  return {
    hasRecentOwnerReply,
    contactRepliedAfterOwner,
    shouldBlockAutoReply: withinQuietWindow && !contactRepliedAfterOwner
  };
}
function applyOwnerReplyGuard(result, ownerReplyWindow) {
  if (result.shouldPauseThread || result.shouldCreateDraft) {
    return result;
  }
  if (ownerReplyWindow.shouldBlockAutoReply) {
    return {
      ...result,
      shouldAutoReply: false,
      continuityReason: "You already answered a moment ago, so automation stayed out of the way.",
      toneGuidance: "Stay silent unless the contact sends something new after the owner reply.",
      handoverReason: "You already replied a moment ago, so I stayed quiet."
    };
  }
  if (ownerReplyWindow.contactRepliedAfterOwner && !result.shouldAutoReply) {
    return {
      ...result,
      shouldAutoReply: true,
      handoverReason: void 0,
      continuityReason: "The contact replied after your last message, so this should continue naturally.",
      toneGuidance: "Reply like the thread is already in motion. No reset-style opener."
    };
  }
  return result;
}
function getSensitivityProfile(sensitivity) {
  switch (sensitivity) {
    case "low":
      return { subtleSignalThreshold: 3, description: "Only react to strong unresolved or mood signals." };
    case "high":
      return { subtleSignalThreshold: 1, description: "React to subtle unresolved or mood cues quickly." };
    default:
      return { subtleSignalThreshold: 2, description: "Balance caution with continuity." };
  }
}
function buildFallbackResult(input, now) {
  const state = input.rollingState;
  const text = input.currentIncomingBatch.toLowerCase();
  const sensitivity = getSensitivityProfile(input.settings.moodDetection.sensitivity);
  const ownerReplyWindow = getOwnerReplyWindowState(input, now);
  const strongUnresolvedSignals = [
    "still",
    "again",
    "not answered",
    "you missed",
    "confused",
    "what do you mean",
    "i do not get it",
    "???",
    "??"
  ];
  const subtleSignals = [
    "wait",
    "so",
    "then",
    "okay but",
    "why though",
    "hmm",
    "alright but"
  ];
  const strongSignalCount = strongUnresolvedSignals.filter((signal) => text.includes(signal)).length;
  const subtleSignalCount = subtleSignals.filter((signal) => text.includes(signal)).length;
  const humanRequested = input.settings.humanHandoverEnabled && ["human", "real person", "agent", "support", "customer service"].some((signal) => text.includes(signal));
  let primaryMood = "neutral";
  let moodConfidence = 0;
  if (input.settings.moodDetection.enabled) {
    if (/(angry|annoyed|frustrated|upset|hate|ridiculous|tired)/.test(text)) {
      primaryMood = "frustrated";
      moodConfidence = 0.72;
    } else if (/(sad|hurt|down|cry|miss you)/.test(text)) {
      primaryMood = "sad";
      moodConfidence = 0.68;
    } else if (/(love|haha|lol|lmao|excited|great|amazing)/.test(text)) {
      primaryMood = "warm";
      moodConfidence = 0.65;
    } else if (/\?/.test(text)) {
      primaryMood = "curious";
      moodConfidence = 0.58;
    } else {
      primaryMood = "neutral";
      moodConfidence = 0.5;
    }
  } else {
    primaryMood = "unknown";
    moodConfidence = 0;
  }
  const lastTouch = state.lastOwnerOutgoingAt || state.lastAutoReplyAt || state.lastIncomingAt || 0;
  const idleMs = lastTouch ? now - lastTouch : Number.POSITIVE_INFINITY;
  const freshDay = !lastTouch || idleMs >= FRESH_DAY_GAP_MS && isDifferentDay(lastTouch, now);
  const unresolved = humanRequested || strongSignalCount > 0 || subtleSignalCount >= sensitivity.subtleSignalThreshold || state.lastSessionState === "unresolved";
  const sessionState = unresolved ? "unresolved" : freshDay ? "fresh_day" : "continuing";
  let continuityReason = freshDay ? "A new day and a long pause make this feel like a fresh session." : "Recent activity suggests this is the same ongoing thread.";
  if (unresolved) {
    continuityReason = humanRequested ? "The contact explicitly asked for a human handoff." : "The message reads like an unresolved follow-up that needs owner review.";
  }
  const shouldPauseThread = unresolved;
  const shouldCreateDraft = unresolved;
  const shouldAutoReply = !unresolved && !ownerReplyWindow.shouldBlockAutoReply;
  if (ownerReplyWindow.shouldBlockAutoReply && !unresolved) {
    continuityReason = "You already answered a moment ago, so automation stayed out of the way.";
  } else if (ownerReplyWindow.contactRepliedAfterOwner && !unresolved) {
    continuityReason = "The contact replied after your last message, so this should continue naturally.";
  }
  return applyOwnerReplyGuard({
    primaryMood,
    moodConfidence,
    sessionState,
    continuityReason,
    toneGuidance: unresolved ? "Keep the draft grounded, specific, and continuity-aware. Do not use fake empathy." : freshDay ? "Use a light opener, then get to the point quickly." : "Reply like the thread is already in motion. No reset-style opener.",
    styleCuesToMirror: normalizeTextList([
      input.styleProfile?.patterns.sentenceStyle ? `${input.styleProfile.patterns.sentenceStyle} sentences` : "",
      input.styleProfile?.patterns.emojiUsage && input.styleProfile.patterns.emojiUsage !== "none" ? `${input.styleProfile.patterns.emojiUsage} emoji usage` : "",
      ...(input.styleProfile?.vocabulary || []).slice(0, 2)
    ]),
    clichesToAvoid: normalizeTextList([
      "How can I help you?",
      "I understand how you feel",
      "Thanks for reaching out",
      ...input.styleProfile?.bannedPhrases || []
    ]),
    shouldAutoReply,
    shouldCreateDraft,
    shouldPauseThread,
    handoverReason: humanRequested ? "Contact requested a human response" : unresolved ? "Judge flagged uncertainty" : void 0
  }, ownerReplyWindow);
}
function extractJsonObject(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  return text.slice(start, end + 1);
}
class ConversationJudgeService {
  async judge(input) {
    const state = input.rollingState;
    if (state.status === "dead") {
      return {
        primaryMood: "blocked",
        moodConfidence: 1,
        sessionState: "dead",
        continuityReason: "This thread is permanently excluded from automation.",
        toneGuidance: "Do not reply.",
        styleCuesToMirror: [],
        clichesToAvoid: [],
        shouldAutoReply: false,
        shouldCreateDraft: false,
        shouldPauseThread: false,
        handoverReason: state.pauseReason || "Thread is dead"
      };
    }
    if (state.status === "paused") {
      return {
        primaryMood: state.rollingPrimaryMood || "paused",
        moodConfidence: state.rollingMoodConfidence || 1,
        sessionState: "paused",
        continuityReason: "This thread is paused and can only be reactivated by an owner follow-up.",
        toneGuidance: "Do not reply.",
        styleCuesToMirror: [],
        clichesToAvoid: [],
        shouldAutoReply: false,
        shouldCreateDraft: false,
        shouldPauseThread: false,
        handoverReason: state.pauseReason || "Thread is paused"
      };
    }
    const now = Date.now();
    const fallback = buildFallbackResult(input, now);
    const ownerReplyWindow = getOwnerReplyWindowState(input, now);
    if (!input.settings.moodDetection.enabled) {
      return fallback;
    }
    const sensitivity = getSensitivityProfile(input.settings.moodDetection.sensitivity);
    const systemPrompt = [
      "You are a conversation judge for a WhatsApp auto-reply bot.",
      "Return exactly one JSON object and nothing else.",
      "The JSON must follow this contract:",
      '{"primaryMood":"string","moodConfidence":0..1,"sessionState":"fresh_day|continuing|unresolved","continuityReason":"string","toneGuidance":"string","styleCuesToMirror":["..."],"clichesToAvoid":["..."],"shouldAutoReply":true|false,"shouldCreateDraft":true|false,"shouldPauseThread":true|false,"handoverReason":"optional string"}',
      "Rules:",
      "- Favor continuity. Only mark fresh_day when it genuinely feels like a new session.",
      "- Use unresolved when uncertainty, emotional risk, or unresolved context makes auto-reply unsafe.",
      "- A recent owner reply only blocks auto-reply during a short quiet window when the current incoming batch predates that owner reply.",
      "- If the contact has sent a new message after the owner reply, treat it as a continuing thread and do not block just because owner history exists.",
      "- No canned assistant phrasing in tone guidance.",
      "- Style cues must be grounded in the provided style profile or message history.",
      "- Avoid cliches and fake empathy.",
      `Sensitivity mode: ${input.settings.moodDetection.sensitivity}. ${sensitivity.description}`
    ].join("\n");
    const userPrompt = [
      `Current incoming batch:
${input.currentIncomingBatch}`,
      `Current incoming batch timestamp:
${input.currentIncomingAt}`,
      `Recent thread history:
${input.recentThreadHistory.map((item) => `${item.role}: ${item.content}`).join("\n") || "None"}`,
      `Owner reply history:
${input.ownerReplyHistory.join("\n") || "None"}`,
      `Rolling state:
${JSON.stringify(input.rollingState, null, 2)}`,
      `Style profile:
${JSON.stringify({
        vocabulary: input.styleProfile?.vocabulary || [],
        bannedPhrases: input.styleProfile?.bannedPhrases || [],
        patterns: input.styleProfile?.patterns || null,
        sampleMessages: (input.styleProfile?.sampleMessages || []).slice(0, 5)
      }, null, 2)}`
    ].join("\n\n");
    try {
      const responseText = await generateModelText(systemPrompt, userPrompt);
      const jsonText = extractJsonObject(responseText);
      if (!jsonText) {
        throw new Error("Judge response did not contain JSON");
      }
      const parsed = judgeSchema.parse(JSON.parse(jsonText));
      return applyOwnerReplyGuard({
        ...parsed,
        styleCuesToMirror: normalizeTextList(parsed.styleCuesToMirror),
        clichesToAvoid: normalizeTextList(parsed.clichesToAvoid)
      }, ownerReplyWindow);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      log("WARN", `[Judge] Falling back to heuristic judge for ${input.rollingState.contactId}: ${errorMessage}`);
      log("DEBUG", `[Judge] Fallback context: ${JSON.stringify({
        currentIncomingAt: input.currentIncomingAt,
        stateStatus: input.rollingState.status,
        recentThreadHistoryCount: input.recentThreadHistory.length,
        ownerReplyHistoryCount: input.ownerReplyHistory.length,
        incomingPreview: input.currentIncomingBatch.slice(0, 120)
      })}`);
      return fallback;
    }
  }
}
const conversationJudgeService = new ConversationJudgeService();
class OwnerInterceptService {
  // Map of chatId -> owner activity
  activeChats = /* @__PURE__ */ new Map();
  // How long to remember owner activity before expiring (default: 5 minutes)
  ACTIVITY_TTL_MS = 5 * 60 * 1e3;
  constructor() {
    setInterval(() => this.cleanup(), 60 * 1e3);
  }
  /**
   * Called when the owner sends a message to a chat.
   * This signals that the owner is taking over the conversation.
   */
  onOwnerMessage(chatId, msg, mediaContext) {
    const existing = this.activeChats.get(chatId);
    const contactId = chatId.replace("@c.us", "");
    log("INFO", `[OwnerIntercept] Owner messaged ${chatId}: "${msg.body.substring(0, 50)}..."${mediaContext ? " [with media]" : ""}`);
    this.activeChats.set(chatId, {
      ownerMessage: msg,
      ownerMessageText: msg.body,
      ownerMediaContext: mediaContext,
      timestamp: Date.now(),
      pendingCustomerMessages: existing?.pendingCustomerMessages || []
    });
    const messageToEmbed = mediaContext ? `${msg.body}
[Media: ${mediaContext}]` : msg.body;
    embedMessage(contactId, "owner", messageToEmbed).catch((err) => log("ERROR", `[OwnerIntercept] Failed to embed owner message: ${err}`));
  }
  /**
   * Called when a customer message is queued. We track it here in case
   * the owner responds before the bot does.
   */
  trackCustomerMessage(chatId, msg) {
    const existing = this.activeChats.get(chatId);
    if (existing) {
      existing.pendingCustomerMessages.push(msg);
    } else {
      this.activeChats.set(chatId, {
        ownerMessage: null,
        ownerMessageText: "",
        timestamp: Date.now(),
        pendingCustomerMessages: [msg]
      });
    }
  }
  /**
   * Check if the owner has recently messaged this chat.
   * Used before generating an AI reply to decide if we should inject owner context.
   */
  hasOwnerActivity(chatId) {
    const activity = this.activeChats.get(chatId);
    if (!activity || !activity.ownerMessageText) return false;
    const age = Date.now() - activity.timestamp;
    if (age > this.ACTIVITY_TTL_MS) {
      this.activeChats.delete(chatId);
      return false;
    }
    return true;
  }
  /**
   * Get the owner's message for context injection into the AI prompt.
   */
  getOwnerContext(chatId) {
    const activity = this.activeChats.get(chatId);
    if (!activity || !activity.ownerMessageText) return null;
    return {
      ownerMessage: activity.ownerMessageText,
      ownerMediaContext: activity.ownerMediaContext,
      customerMessages: activity.pendingCustomerMessages.map((m) => m.body)
    };
  }
  /**
   * Clear activity for a chat after the bot has processed it.
   */
  clearChat(chatId) {
    log("DEBUG", `[OwnerIntercept] Clearing activity for ${chatId}`);
    this.activeChats.delete(chatId);
  }
  /**
   * Cleanup stale entries to prevent memory leaks.
   */
  cleanup() {
    const now = Date.now();
    let cleaned = 0;
    for (const [chatId, activity] of this.activeChats.entries()) {
      if (now - activity.timestamp > this.ACTIVITY_TTL_MS) {
        this.activeChats.delete(chatId);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      log("DEBUG", `[OwnerIntercept] Cleaned up ${cleaned} stale entries`);
    }
  }
  /**
   * Get debug info about active chats.
   */
  getActiveChats() {
    return Array.from(this.activeChats.keys());
  }
}
const ownerInterceptService = new OwnerInterceptService();
const PAUSE_EXPIRY_MS = 10 * 24 * 60 * 60 * 1e3;
function buildDefaultState(contactId) {
  return {
    contactId,
    status: "active",
    rollingMoodTrend: "unknown",
    lastSessionState: "fresh_day"
  };
}
function summarizeJudge(result) {
  const reasons = [result.continuityReason, result.toneGuidance, result.handoverReason].filter(Boolean).join(" | ");
  return [
    `session=${result.sessionState}`,
    `mood=${result.primaryMood} (${result.moodConfidence.toFixed(2)})`,
    `auto=${result.shouldAutoReply}`,
    `draft=${result.shouldCreateDraft}`,
    `pause=${result.shouldPauseThread}`,
    reasons
  ].filter(Boolean).join("; ");
}
function classifyMoodPolarity(mood) {
  const normalized = (mood || "").toLowerCase();
  if (["angry", "frustrated", "sad", "anxious", "confused", "upset", "hurt"].includes(normalized)) {
    return "negative";
  }
  if (["happy", "playful", "affectionate", "excited", "warm", "curious"].includes(normalized)) {
    return "positive";
  }
  return "neutral";
}
function deriveMoodTrend(previousMood, nextMood) {
  const previousPolarity = classifyMoodPolarity(previousMood);
  const nextPolarity = classifyMoodPolarity(nextMood);
  if (previousPolarity === "neutral" || nextPolarity === "neutral" || previousPolarity === nextPolarity) {
    return "steady";
  }
  if (previousPolarity === "positive" && nextPolarity === "negative") {
    return "escalating";
  }
  if (previousPolarity === "negative" && nextPolarity === "positive") {
    return "de_escalating";
  }
  return "unknown";
}
class ThreadLifecycleService {
  async getState(contactId) {
    const state = await getThreadState(contactId) || buildDefaultState(contactId);
    return await this.expirePausedStateIfNeeded(state);
  }
  async recordIncoming(contactId, timestamp = Date.now()) {
    const state = await this.getState(contactId);
    return await updateThreadState(contactId, {
      ...state,
      lastIncomingAt: timestamp
    });
  }
  async recordOwnerOutgoing(contactId, timestamp = Date.now()) {
    const state = await this.getState(contactId);
    const updates = {
      lastOwnerOutgoingAt: timestamp
    };
    if (state.status === "paused") {
      updates.status = "active";
      updates.pausedAt = void 0;
      updates.pauseReason = void 0;
      updates.lastSessionState = "continuing";
      log("INFO", `[ThreadLifecycle] Reactivated paused thread for ${contactId} after owner follow-up`);
    }
    return await updateThreadState(contactId, updates);
  }
  async recordAutoReply(contactId, judgeResult, timestamp = Date.now()) {
    const state = await this.getState(contactId);
    return await updateThreadState(contactId, {
      ...state,
      status: state.status === "dead" ? "dead" : "active",
      lastAutoReplyAt: timestamp,
      lastJudgeSummary: summarizeJudge(judgeResult),
      rollingPrimaryMood: judgeResult.primaryMood,
      rollingMoodConfidence: judgeResult.moodConfidence,
      rollingMoodTrend: deriveMoodTrend(state.rollingPrimaryMood, judgeResult.primaryMood),
      lastSessionState: judgeResult.sessionState === "unresolved" ? "continuing" : judgeResult.sessionState
    });
  }
  async updateJudgeSnapshot(contactId, judgeResult) {
    const state = await this.getState(contactId);
    return await updateThreadState(contactId, {
      ...state,
      lastJudgeSummary: summarizeJudge(judgeResult),
      rollingPrimaryMood: judgeResult.primaryMood,
      rollingMoodConfidence: judgeResult.moodConfidence,
      rollingMoodTrend: deriveMoodTrend(state.rollingPrimaryMood, judgeResult.primaryMood),
      lastSessionState: judgeResult.sessionState
    });
  }
  async pauseThread(contactId, reason, judgeResult, timestamp = Date.now()) {
    log("INFO", `[ThreadLifecycle] Pausing thread ${contactId}: ${reason}`);
    return await updateThreadState(contactId, {
      contactId,
      status: "paused",
      pausedAt: timestamp,
      deadAt: void 0,
      pauseReason: reason,
      lastJudgeSummary: summarizeJudge(judgeResult),
      rollingPrimaryMood: judgeResult.primaryMood,
      rollingMoodConfidence: judgeResult.moodConfidence,
      rollingMoodTrend: "steady",
      lastSessionState: "paused"
    });
  }
  async markDead(contactId, reason, timestamp = Date.now()) {
    log("INFO", `[ThreadLifecycle] Marking thread ${contactId} as dead: ${reason}`);
    return await updateThreadState(contactId, {
      contactId,
      status: "dead",
      deadAt: timestamp,
      pauseReason: reason,
      lastJudgeSummary: reason,
      lastSessionState: "dead"
    });
  }
  getPauseExpiryMs() {
    return PAUSE_EXPIRY_MS;
  }
  formatJudgeSummary(result) {
    return summarizeJudge(result);
  }
  async expirePausedStateIfNeeded(state) {
    if (state.status !== "paused" || !state.pausedAt) {
      return state;
    }
    const ownerFollowedUp = !!state.lastOwnerOutgoingAt && state.lastOwnerOutgoingAt > state.pausedAt;
    const pauseExpired = Date.now() - state.pausedAt >= PAUSE_EXPIRY_MS;
    if (!ownerFollowedUp && pauseExpired) {
      return await this.markDead(
        state.contactId,
        state.pauseReason || "Paused thread expired without owner follow-up"
      );
    }
    return state;
  }
}
const threadLifecycleService = new ThreadLifecycleService();
const FEATURE_DEFAULTS = {
  personal: {
    smartQueue: { enabled: true, maxBatchSize: 10 },
    ownerInterception: true,
    memory: { enabled: true },
    styleLearning: true,
    multimodal: true,
    // Personal Edition Features - Enabled
    personalNotes: true,
    contactCategories: true,
    contactManagement: true,
    moodDetection: true,
    personalAnalytics: true,
    // Business Edition Features - Disabled
    productCatalog: false,
    businessProfile: false,
    currencySettings: false,
    businessAnalytics: false,
    teamCollaboration: false,
    licensing: { enabled: false },
    debugTools: true,
    canSwitchEdition: true
  },
  business: {
    smartQueue: { enabled: true, maxBatchSize: 5 },
    // More conservative
    ownerInterception: true,
    memory: { enabled: true },
    // GDPR-compliant with Forget Me
    styleLearning: false,
    // Professional tone preferred
    multimodal: true,
    // Personal Edition Features - Disabled
    personalNotes: false,
    contactCategories: false,
    contactManagement: false,
    moodDetection: false,
    personalAnalytics: false,
    // Business Edition Features - Enabled
    productCatalog: true,
    businessProfile: true,
    currencySettings: true,
    businessAnalytics: true,
    teamCollaboration: true,
    licensing: { enabled: true },
    debugTools: false,
    canSwitchEdition: false
    // Locked
  },
  dev: {
    smartQueue: { enabled: true, maxBatchSize: 100 },
    ownerInterception: true,
    memory: { enabled: true },
    styleLearning: true,
    multimodal: true,
    // All features enabled for development
    personalNotes: true,
    contactCategories: true,
    contactManagement: true,
    moodDetection: true,
    personalAnalytics: true,
    productCatalog: true,
    businessProfile: true,
    currencySettings: true,
    businessAnalytics: true,
    teamCollaboration: true,
    licensing: { enabled: true, serverUrl: "http://localhost:3000" },
    debugTools: true,
    canSwitchEdition: true
  }
};
class WhatsAppClient {
  client = null;
  status = "disconnected";
  qrCodeDataUrl = null;
  isRunning = false;
  startPromise = null;
  stopPromise = null;
  needsClientReset = false;
  connectionProbeId = 0;
  unreadPollTimer = null;
  connectedAtMs = 0;
  seenMessageIds = /* @__PURE__ */ new Set();
  seenMessageOrder = [];
  queueService;
  contactManagementService;
  automatedOutgoingGuards = /* @__PURE__ */ new Map();
  constructor() {
    this.contactManagementService = ContactManagementService.getInstance();
    this.queueService = new SmartQueueService((channel, data) => this.broadcastToRenderer(channel, data));
    this.initClient();
  }
  initClient() {
    const userDataPath = electron.app.getPath("userData");
    const authPath = path$1.join(userDataPath, ".wwebjs_auth");
    this.client = new whatsappWeb_js.Client({
      authStrategy: new whatsappWeb_js.LocalAuth({
        dataPath: authPath,
        rmMaxRetries: 10
      }),
      puppeteer: {
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-accelerated-2d-canvas",
          "--no-first-run",
          "--disable-gpu"
        ]
      }
    });
    this.setupEventHandlers();
  }
  setupEventHandlers() {
    if (!this.client) return;
    this.client.on("qr", async (qr) => {
      log("INFO", "QR Code received, waiting for scan...");
      this.status = "qr_ready";
      this.qrCodeDataUrl = await qrcode__namespace.toDataURL(qr);
      this.broadcastToRenderer(IPC_CHANNELS.ON_QR, this.qrCodeDataUrl);
    });
    this.client.on("ready", async () => {
      this.connectionProbeId++;
      this.markConnected("ready");
      try {
        const page = this.client.pupPage;
        if (page) {
          await page.evaluate(() => {
            const windowAny = window;
            if (!windowAny.Store) windowAny.Store = {};
            if (!windowAny.Store.ContactMethods) windowAny.Store.ContactMethods = {};
            if (!windowAny.Store.ContactMethods.getIsMyContact) {
              windowAny.Store.ContactMethods.getIsMyContact = () => false;
              console.log("[JStar] Injected getIsMyContact polyfill");
            }
          });
          log("INFO", "Applied contact lookup patch successfully");
        }
      } catch (patchError) {
        log("WARN", `Failed to apply contact lookup patch: ${patchError}`);
      }
    });
    this.client.on("authenticated", () => {
      log("INFO", "WhatsApp authenticated successfully");
      this.status = "connecting";
      this.qrCodeDataUrl = null;
      this.broadcastToRenderer(IPC_CHANNELS.ON_AUTHENTICATED, true);
      void this.startConnectionProbe();
    });
    this.client.on("auth_failure", (msg) => {
      log("ERROR", `Authentication failed: ${msg}`);
      this.isRunning = false;
      this.status = "disconnected";
      this.needsClientReset = true;
      this.connectionProbeId++;
    });
    this.client.on("disconnected", (reason) => {
      log("WARN", `WhatsApp disconnected: ${reason}`);
      this.isRunning = false;
      this.status = "disconnected";
      this.qrCodeDataUrl = null;
      this.needsClientReset = true;
      this.connectionProbeId++;
      this.stopUnreadPolling();
      this.broadcastToRenderer(IPC_CHANNELS.ON_DISCONNECTED, reason);
    });
    this.client.on("message", async (msg) => {
      if (!this.isRunning) return;
      if (!this.registerSeenMessage(msg.id._serialized)) return;
      await this.handleIncomingMessage(msg);
    });
    this.client.on("message_create", async (msg) => {
      if (!this.isRunning) return;
      if (msg.fromMe) {
        this.registerSeenMessage(msg.id._serialized);
        await this.handleOwnerMessage(msg);
      }
    });
    this.client.on("message_revoke_everyone", async (msg) => {
      if (!this.isRunning) return;
      if (msg) {
        this.queueService.removeMessage(msg.from, msg.id._serialized);
      }
    });
  }
  /**
   * Handle outgoing messages from the owner.
   * Detects when owner is typing to a customer and pauses bot responses.
   */
  async handleOwnerMessage(msg) {
    try {
      const chatId = msg.to;
      if (this.consumeAutomatedOutgoingGuard(chatId)) {
        log("DEBUG", `[OwnerIntercept] Ignoring automated outgoing message for ${chatId}`);
        return;
      }
      const contactId = this.normalizeContactId(chatId);
      const ownerTimestamp = typeof msg.timestamp === "number" ? msg.timestamp * 1e3 : Date.now();
      await threadLifecycleService.recordOwnerOutgoing(contactId, ownerTimestamp);
      const settings = await getSettings();
      const features = FEATURE_DEFAULTS[settings.edition || "personal"];
      if (!features.ownerInterception) return;
      if (settings.ownerIntercept?.enabled === false) return;
      log("INFO", `[OwnerIntercept] Owner sent message to ${chatId}: "${msg.body.substring(0, 30)}..."`);
      let ownerMediaContext;
      if (msg.hasMedia) {
        try {
          const media = await msg.downloadMedia();
          if (media) {
            const mime = media.mimetype;
            if (settings.voiceEnabled && (mime.includes("audio") || mime.includes("ogg"))) {
              log("INFO", "[OwnerIntercept] Owner sent voice note - analyzing...");
              const analysis = await analyzeMedia("audio", media.data, mime);
              if (analysis) {
                ownerMediaContext = `[OWNER VOICE NOTE]: "${analysis}"`;
              }
            }
            if (settings.visionEnabled && msg.type === "sticker") {
              log("INFO", "[OwnerIntercept] Owner sent sticker (may be animated) - analyzing...");
              const analysis = await analyzeMedia("sticker", media.data, mime);
              if (analysis) {
                ownerMediaContext = `[OWNER STICKER]: ${analysis}`;
              }
            }
            if (settings.visionEnabled && msg.type !== "sticker" && mime.includes("image")) {
              log("INFO", "[OwnerIntercept] Owner sent image - analyzing...");
              const analysis = await analyzeMedia("image", media.data, mime);
              if (analysis) {
                ownerMediaContext = `[OWNER IMAGE]: ${analysis}`;
              }
            }
            if (settings.visionEnabled && mime.includes("video")) {
              log("INFO", "[OwnerIntercept] Owner sent video - analyzing...");
              const analysis = await analyzeMedia("video", media.data, mime);
              if (analysis) {
                ownerMediaContext = `[OWNER VIDEO]: ${analysis}`;
              }
            }
          }
        } catch (mediaError) {
          log("WARN", `[OwnerIntercept] Failed to analyze owner media: ${mediaError}`);
        }
      }
      if (this.queueService.hasPendingBuffer(chatId)) {
        log("INFO", `[OwnerIntercept] Pending queue found - pausing and injecting context`);
        ownerInterceptService.onOwnerMessage(chatId, msg, ownerMediaContext);
        const pauseMs = settings.ownerIntercept?.pauseDurationMs || 15e3;
        this.queueService.pauseForOwner(chatId, pauseMs);
      } else {
        ownerInterceptService.onOwnerMessage(chatId, msg, ownerMediaContext);
        log("DEBUG", `[OwnerIntercept] No pending queue - tracking owner activity for context`);
      }
    } catch (error) {
      log("ERROR", `[OwnerIntercept] Error handling owner message: ${error}`);
    }
  }
  async handleIncomingMessage(msg) {
    try {
      const settings = await getSettings();
      if (msg.fromMe) return;
      if (msg.from.includes("@newsletter")) return;
      const ignoredTypes = ["e2e_notification", "call_log", "protocol", "gp2", "notification_template", "ciphertext", "revoked"];
      if (ignoredTypes.includes(msg.type)) return;
      await this.syncContactFromMessage(msg);
      let contact;
      try {
        contact = await msg.getContact();
      } catch (e) {
        log("WARN", `Contact lookup failed: ${e}`);
      }
      let contactName = "Unknown";
      let contactNumber = this.normalizeContactId(msg.from);
      if (contact) {
        contactName = contact.name || contact.pushname || contact.number || contactNumber;
        contactNumber = contact.number || contactNumber;
      } else {
        const rawName = msg._data?.notifyName || msg._data?.pushname;
        contactName = rawName || contactNumber;
      }
      const eligibility = this.evaluateReplyEligibility(msg, settings, contact);
      if (!eligibility.shouldReply) {
        if (eligibility.surfaceInUi) {
          await this.recordSkippedDecision({
            chatId: msg.from,
            contactName,
            contactNumber,
            originalMessageId: msg.id._serialized,
            query: this.describeIncomingQuery(msg),
            reason: eligibility.reason || "Message skipped by inbound filter",
            emitFeedEvent: true
          });
        }
        return;
      }
      await analyticsService.trackMessage(
        msg.id._serialized,
        "received",
        contactNumber,
        contactName,
        msg.body
      );
      let multimodalContext = "";
      const multimodalAttachments = [];
      if (msg.hasMedia) {
        try {
          const media = await msg.downloadMedia();
          if (media) {
            const mime = media.mimetype;
            if (settings.voiceEnabled && (mime.includes("audio") || mime.includes("ogg"))) {
              log("INFO", "Queued Voice Note for direct Gemini reply");
              multimodalAttachments.push(createMultimodalAttachment("audio", media.data, mime));
              multimodalContext = "[VOICE NOTE ATTACHMENT]";
            } else if (settings.visionEnabled && msg.type === "sticker") {
              log("INFO", "Queued Sticker for direct Gemini reply");
              multimodalAttachments.push(createMultimodalAttachment("sticker", media.data, mime));
              multimodalContext = "[STICKER ATTACHMENT]";
            } else if (settings.visionEnabled && msg.type !== "sticker" && mime.includes("image")) {
              log("INFO", "Queued Image for direct Gemini reply");
              multimodalAttachments.push(createMultimodalAttachment("image", media.data, mime));
              multimodalContext = "[IMAGE ATTACHMENT]";
            } else if (settings.visionEnabled && mime.includes("video")) {
              log("INFO", "Queued Video for direct Gemini reply");
              multimodalAttachments.push(createMultimodalAttachment("video", media.data, mime));
              multimodalContext = "[VIDEO ATTACHMENT]";
            }
          }
        } catch (mediaError) {
          log("ERROR", `Failed to download/process media: ${mediaError}`);
        }
      }
      const bufferedMsg = msg;
      bufferedMsg._multimodalContext = multimodalContext;
      bufferedMsg._multimodalAttachments = multimodalAttachments;
      if (!this.queueService.hasPendingBuffer(msg.from)) {
        ownerInterceptService.clearChat(msg.from);
        log("DEBUG", `[OwnerIntercept] New conversation - cleared stale owner context for ${msg.from}`);
      }
      this.queueService.enqueue(
        msg.from,
        msg,
        (messages) => this.processAggregatedMessages(messages, settings, contactName)
      );
    } catch (error) {
      log("ERROR", `Error handling message: ${error}`);
    }
  }
  /**
   * Sync contact from incoming message
   */
  async syncContactFromMessage(msg) {
    try {
      let contactName = "Unknown";
      let contactNumber = this.normalizeContactId(msg.from);
      let isSaved = false;
      let contact;
      try {
        contact = await msg.getContact();
      } catch (e) {
        log("WARN", `Contact lookup failed: ${e}`);
      }
      if (contact) {
        contactName = contact.name || contact.pushname || contact.number || contactNumber;
        contactNumber = contact.number || contactNumber;
        isSaved = contact.isMyContact || false;
      } else {
        const rawName = msg._data?.notifyName || msg._data?.pushname;
        contactName = rawName || contactNumber;
      }
      await this.contactManagementService.syncContactFromWhatsApp({
        id: msg.from,
        name: contactName,
        number: contactNumber,
        isSaved
      });
    } catch (error) {
      log("WARN", `Failed to sync contact from message: ${error}`);
    }
  }
  async processAggregatedMessages(messages, settings, contactName) {
    const features = FEATURE_DEFAULTS[settings.edition || "personal"];
    if (messages.length === 0) return { status: "skipped" };
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg) return { status: "skipped" };
    const contactNumber = this.normalizeContactId(lastMsg.from);
    try {
      let chat;
      try {
        chat = await lastMsg.getChat();
      } catch (chatError) {
        log("ERROR", `Failed to get chat context: ${chatError}`);
        return { status: "failed", error: "Chat context unavailable" };
      }
      const combinedQuery = messages.map((m) => m.body.trim()).filter(Boolean).join("\n");
      const effectiveQuery = combinedQuery || "(Media-only message)";
      const bufferedMessages = messages;
      const combinedMultimodal = bufferedMessages.map((m) => m._multimodalContext).filter(Boolean).join("\n\n");
      const combinedAttachments = bufferedMessages.flatMap((m) => m._multimodalAttachments || []);
      const hasMultimodalAttachments = combinedAttachments.length > 0;
      const judgeInput = combinedMultimodal ? combinedQuery ? `${combinedQuery}
${combinedMultimodal}` : combinedMultimodal : effectiveQuery;
      const batchTimestamp = typeof lastMsg.timestamp === "number" ? lastMsg.timestamp * 1e3 : Date.now();
      const existingThreadState = await threadLifecycleService.getState(contactNumber);
      await threadLifecycleService.recordIncoming(contactNumber, batchTimestamp);
      log("INFO", `[SmartQueue] Processing aggregated query (${messages.length} msgs) from ${contactName}: "${(combinedQuery || combinedMultimodal || effectiveQuery).substring(0, 50)}..."`);
      let history = [];
      let memoryHints = [];
      const ownerReplyHistory = [];
      try {
        if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
          const semanticQuery = combinedQuery || combinedMultimodal || effectiveQuery;
          const [semanticMemories, recentMemoriesRaw] = await Promise.all([
            recallMemory(contactNumber, semanticQuery, 5),
            getRecentHistory(contactNumber, 8)
          ]);
          const recentMemories = recentMemoriesRaw.filter((mem) => !(mem.role === "user" && mem.text === effectiveQuery)).sort((a, b) => a.timestamp - b.timestamp);
          for (const mem of recentMemories) {
            const content = mem.mediaContext ? `${mem.text}
[Media: ${mem.mediaContext}]` : mem.text;
            if (mem.role === "owner") {
              ownerReplyHistory.push(content);
              continue;
            }
            history.push({
              role: mem.role === "assistant" ? "model" : "user",
              content
            });
          }
          const recentMemoryKeys = new Set(
            recentMemories.map((mem) => `${mem.role}:${mem.text}:${mem.mediaContext}`)
          );
          memoryHints = semanticMemories.filter((mem) => !recentMemoryKeys.has(`${mem.role}:${mem.text}:${mem.mediaContext}`)).sort((a, b) => b.relevance - a.relevance).slice(0, 4).map((mem) => {
            const prefix = mem.role === "assistant" ? "Earlier owner reply" : mem.role === "owner" ? "Earlier manual owner message" : "Earlier contact message";
            const content = mem.mediaContext ? `${mem.text}
[Media: ${mem.mediaContext}]` : mem.text;
            return `${prefix}: ${content}`;
          });
          log("DEBUG", `[Memory] Retrieved ${semanticMemories.length} semantic + ${recentMemories.length} recent memories for ${contactName}`);
        } else {
          const fetchedMessages = await chat.fetchMessages({ limit: 30 });
          const currentBatchIds = new Set(messages.map((m) => m.id._serialized));
          const historyPromises = fetchedMessages.filter((m) => !currentBatchIds.has(m.id._serialized)).map(async (m) => {
            const context = await getMessageContext(m.id._serialized);
            const role = m.fromMe ? "model" : "user";
            const content = context ? `${m.body}
[Context: ${context}]` : m.body;
            const timestamp = typeof m.timestamp === "number" ? m.timestamp * 1e3 : 0;
            return { role, content, timestamp };
          });
          history = (await Promise.all(historyPromises)).sort((a, b) => a.timestamp - b.timestamp).map(({ role, content }) => ({ role, content }));
        }
      } catch (histError) {
        log("WARN", `Failed to fetch history: ${histError}`);
      }
      const ownerContext = ownerInterceptService.getOwnerContext(contactNumber + "@c.us");
      if (ownerContext && settings.ownerIntercept?.enabled !== false) {
        const ownerFullMessage = ownerContext.ownerMediaContext ? `${ownerContext.ownerMessage}
${ownerContext.ownerMediaContext}` : ownerContext.ownerMessage;
        ownerReplyHistory.unshift(ownerFullMessage);
      }
      if (features.memory.enabled && settings.conversationMemory?.enabled !== false && !hasMultimodalAttachments) {
        try {
          await embedMessage(contactNumber, "user", effectiveQuery, combinedMultimodal || void 0);
        } catch (embedError) {
          log("WARN", `Failed to embed user message: ${embedError}`);
        }
      }
      let styleContext;
      if (features.styleLearning) {
        styleContext = await styleProfileService.getStyleForChat(contactNumber);
      }
      const judgeResult = await conversationJudgeService.judge({
        currentIncomingBatch: judgeInput,
        currentIncomingAt: batchTimestamp,
        recentThreadHistory: history,
        ownerReplyHistory,
        rollingState: existingThreadState,
        styleProfile: styleContext,
        settings
      });
      await threadLifecycleService.updateJudgeSnapshot(contactNumber, judgeResult);
      if (ownerContext) {
        ownerInterceptService.clearChat(contactNumber + "@c.us");
      }
      if (judgeResult.sessionState === "dead") {
        await this.recordSkippedDecision({
          chatId: chat.id._serialized,
          contactName,
          contactNumber,
          originalMessageId: lastMsg.id._serialized,
          query: effectiveQuery,
          reason: judgeResult.handoverReason || "Dead thread blocked automation",
          messageCount: messages.length,
          judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
          threadStatusAtCreation: existingThreadState.status,
          isHandover: true,
          handoverReason: judgeResult.handoverReason
        });
        return { status: "skipped", error: judgeResult.handoverReason || "Dead thread blocked automation" };
      }
      if (judgeResult.sessionState === "paused") {
        await this.recordSkippedDecision({
          chatId: chat.id._serialized,
          contactName,
          contactNumber,
          originalMessageId: lastMsg.id._serialized,
          query: effectiveQuery,
          reason: judgeResult.handoverReason || "Paused thread blocked automation",
          messageCount: messages.length,
          judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
          threadStatusAtCreation: existingThreadState.status,
          isHandover: true,
          handoverReason: judgeResult.handoverReason
        });
        return { status: "skipped", error: judgeResult.handoverReason || "Paused thread blocked automation" };
      }
      const shouldPauseThread = judgeResult.shouldPauseThread;
      const shouldCreateDraft = judgeResult.shouldCreateDraft || settings.draftMode;
      if (!judgeResult.shouldAutoReply && !shouldCreateDraft) {
        await this.recordSkippedDecision({
          chatId: chat.id._serialized,
          contactName,
          contactNumber,
          originalMessageId: lastMsg.id._serialized,
          query: effectiveQuery,
          reason: judgeResult.handoverReason || "Judge blocked auto-reply",
          messageCount: messages.length,
          judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
          threadStatusAtCreation: existingThreadState.status,
          isHandover: judgeResult.shouldPauseThread,
          handoverReason: judgeResult.handoverReason
        });
        return { status: "skipped", error: judgeResult.handoverReason || "Judge blocked auto-reply" };
      }
      const reply = await generateAIReply({
        userMessage: combinedQuery,
        systemPrompt: settings.systemPrompt,
        history,
        memoryHints,
        multimodalContext: combinedMultimodal,
        multimodalAttachments: combinedAttachments,
        styleContext,
        contactId: contactNumber,
        contactName,
        judgeResult,
        threadState: existingThreadState,
        ownerReplyHistory,
        deliveryMode: shouldCreateDraft ? "draft" : "auto_reply"
      });
      if (!reply) {
        log("WARN", "No reply generated by AI (Empty response)");
        await this.recordSkippedDecision({
          chatId: chat.id._serialized,
          contactName,
          contactNumber,
          originalMessageId: lastMsg.id._serialized,
          query: effectiveQuery,
          reason: "Empty AI Response",
          messageCount: messages.length,
          judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
          threadStatusAtCreation: existingThreadState.status
        });
        return { status: "skipped", error: "Empty AI Response" };
      }
      const mediaMemoryToPersist = reply.mediaMemory?.trim() || (hasMultimodalAttachments ? combinedAttachments.length === 1 ? "person sent a media attachment." : "person sent multiple media attachments." : "");
      if (mediaMemoryToPersist) {
        try {
          if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
            await embedMessage(contactNumber, "user", effectiveQuery, mediaMemoryToPersist);
          }
          await Promise.all(
            bufferedMessages.filter((message) => (message._multimodalAttachments || []).length > 0).map((message) => saveMessageContext(message.id._serialized, mediaMemoryToPersist))
          );
        } catch (memoryError) {
          log("WARN", `Failed to persist multimodal memory: ${memoryError}`);
        }
      }
      if (shouldPauseThread) {
        await threadLifecycleService.pauseThread(
          contactNumber,
          judgeResult.handoverReason || judgeResult.continuityReason,
          judgeResult
        );
      }
      if (shouldCreateDraft) {
        const postJudgeState = await threadLifecycleService.getState(contactNumber);
        const draft = {
          id: `draft_${Date.now()}`,
          status: "draft",
          chatId: chat.id._serialized,
          contactName,
          contactNumber,
          originalMessageId: lastMsg.id._serialized,
          query: effectiveQuery,
          proposedReply: reply.text,
          sentiment: reply.sentiment,
          isHandover: shouldPauseThread || false,
          handoverReason: judgeResult.handoverReason,
          judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
          threadStatusAtCreation: postJudgeState.status,
          createdAt: Date.now()
        };
        try {
          await addDraft(draft);
          this.broadcastToRenderer(IPC_CHANNELS.ON_NEW_DRAFT, draft);
          log("INFO", `Draft queued for approval: ${draft.id}`);
          return { status: "drafted", reply: reply.text };
        } catch (dbError) {
          log("ERROR", `Failed to save draft to database: ${dbError}`);
          return { status: "failed", error: "Draft DB Error" };
        }
      }
      try {
        const wasSent = await this.sendReplyWithSafeMode(lastMsg, reply.text, settings, "quote");
        if (!wasSent) {
          await this.recordSkippedDecision({
            chatId: chat.id._serialized,
            contactName,
            contactNumber,
            originalMessageId: lastMsg.id._serialized,
            query: effectiveQuery,
            proposedReply: reply.text,
            reason: "Owner intercepted during send",
            messageCount: messages.length,
            judgeSummary: threadLifecycleService.formatJudgeSummary(judgeResult),
            threadStatusAtCreation: existingThreadState.status
          });
          return { status: "skipped", error: "Owner intercepted during send" };
        }
        const now = /* @__PURE__ */ new Date();
        const timeStr = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
        this.broadcastToRenderer(IPC_CHANNELS.ON_ACTIVITY, {
          id: `activity_${Date.now()}`,
          contact: contactName,
          time: timeStr,
          query: effectiveQuery,
          response: reply.text,
          timestamp: Date.now()
        });
        if (features.memory.enabled && settings.conversationMemory?.enabled !== false) {
          try {
            await embedMessage(contactNumber, "assistant", reply.text);
          } catch (embedError) {
            log("WARN", `Failed to embed bot reply: ${embedError}`);
          }
        }
        await threadLifecycleService.recordAutoReply(contactNumber, judgeResult);
        return { status: "sent", reply: reply.text };
      } catch (sendError) {
        log("ERROR", `Failed to send reply: ${sendError}`);
        return { status: "failed", error: "WhatsApp Send Failed" };
      }
    } catch (error) {
      log("ERROR", `Error processing aggregated messages: ${error}`);
      return { status: "failed", error: String(error) };
    }
  }
  describeIncomingQuery(msg) {
    const text = msg.body?.trim();
    if (text) return text;
    return `[${msg.type}]`;
  }
  async enqueueApprovalItem(item) {
    await addDraft(item);
    this.broadcastToRenderer(IPC_CHANNELS.ON_NEW_DRAFT, item);
  }
  async recordSkippedDecision({
    chatId,
    contactName,
    contactNumber,
    originalMessageId,
    query,
    reason,
    messageCount = 1,
    proposedReply = "",
    judgeSummary,
    threadStatusAtCreation,
    isHandover,
    handoverReason,
    emitFeedEvent = false
  }) {
    const timestamp = Date.now();
    const approvalItem = {
      id: `skipped_${originalMessageId}_${timestamp}`,
      status: "skipped",
      chatId,
      contactName,
      contactNumber,
      originalMessageId,
      query,
      proposedReply,
      sentiment: "medium",
      skipReason: reason,
      isHandover,
      handoverReason,
      judgeSummary,
      threadStatusAtCreation,
      createdAt: timestamp
    };
    try {
      await this.enqueueApprovalItem(approvalItem);
    } catch (dbError) {
      log("ERROR", `Failed to persist skipped approval item: ${dbError}`);
    }
    if (emitFeedEvent) {
      const event = {
        contactId: chatId,
        contactName,
        messageCount,
        aggregatedPrompt: query,
        costSaved: 0,
        timestamp,
        status: "skipped",
        error: reason
      };
      this.broadcastToRenderer(IPC_CHANNELS.ON_QUEUE_PROCESSED, event);
    }
  }
  evaluateReplyEligibility(msg, settings, contact) {
    if (msg.fromMe) return { shouldReply: false, reason: "Outgoing message ignored", surfaceInUi: false };
    if (settings.ignoreGroups && msg.from.includes("@g.us")) {
      return { shouldReply: false, reason: "Group message skipped by settings", surfaceInUi: false };
    }
    if (settings.ignoreStatuses && msg.from.includes("@broadcast")) {
      return { shouldReply: false, reason: "Broadcast/status message skipped by settings", surfaceInUi: false };
    }
    if (this.isContactInList(settings.blacklist, msg, contact)) {
      log("DEBUG", `Blocked by blacklist: ${msg.from}`);
      return { shouldReply: false, reason: "Blocked by blacklist", surfaceInUi: true };
    }
    const whitelistEnabled = settings.whitelist.length > 0;
    const isWhitelisted = this.isContactInList(settings.whitelist, msg, contact);
    if (whitelistEnabled) {
      if (!isWhitelisted) {
        log("DEBUG", `Blocked by whitelist-only mode: ${msg.from}`);
        return { shouldReply: false, reason: "Blocked by whitelist-only mode", surfaceInUi: true };
      }
      log("DEBUG", `Allowed by whitelist: ${msg.from}`);
      return { shouldReply: true };
    }
    if (settings.unsavedContactsOnly) {
      const isSaved = contact?.isMyContact || contact?.name && contact?.name !== contact?.number;
      if (isSaved) {
        log("DEBUG", `Skipping message from saved contact: ${contact?.name || msg.from}`);
        return { shouldReply: false, reason: "Saved contact skipped by unsaved-only mode", surfaceInUi: true };
      }
    }
    return { shouldReply: true };
  }
  isContactInList(list, msg, contact) {
    if (list.length === 0) return false;
    const comparableIds = this.getComparableContactIds(msg, contact);
    return list.some((entry) => comparableIds.has(this.normalizeContactToken(entry)));
  }
  getComparableContactIds(msg, contact) {
    const comparableIds = /* @__PURE__ */ new Set();
    comparableIds.add(this.normalizeContactToken(msg.from));
    comparableIds.add(this.normalizeContactToken(this.normalizeContactId(msg.from)));
    if (contact?.number) {
      comparableIds.add(this.normalizeContactToken(contact.number));
    }
    return comparableIds;
  }
  normalizeContactToken(value) {
    const trimmed = value.trim().replace(/[\s+]/g, "").toLowerCase();
    const atIndex = trimmed.indexOf("@");
    if (atIndex === -1) {
      return trimmed;
    }
    return trimmed.slice(0, atIndex);
  }
  normalizeContactId(chatId) {
    return this.normalizeContactToken(chatId);
  }
  markAutomatedOutgoing(chatId) {
    const existing = this.automatedOutgoingGuards.get(chatId);
    this.automatedOutgoingGuards.set(chatId, {
      count: (existing?.count || 0) + 1,
      expiresAt: Date.now() + 5e3
    });
  }
  consumeAutomatedOutgoingGuard(chatId) {
    const existing = this.automatedOutgoingGuards.get(chatId);
    if (!existing) return false;
    if (existing.expiresAt < Date.now()) {
      this.automatedOutgoingGuards.delete(chatId);
      return false;
    }
    if (existing.count <= 1) {
      this.automatedOutgoingGuards.delete(chatId);
    } else {
      this.automatedOutgoingGuards.set(chatId, {
        count: existing.count - 1,
        expiresAt: existing.expiresAt
      });
    }
    return true;
  }
  async sendReplyWithSafeMode(msg, text, settings, replyMode = "quote") {
    const chat = await msg.getChat();
    const chatId = msg.from;
    const messages = this.splitMessage(text);
    for (let i = 0; i < messages.length; i++) {
      const messageText = messages[i];
      if (!messageText) continue;
      if (settings.safeModeEnabled) {
        const delay = this.randomDelay(settings.minDelay, settings.maxDelay);
        log("DEBUG", `Safe mode: waiting ${delay}ms before reply ${i + 1}/${messages.length}`);
        await this.sleep(delay);
        if (settings.ownerIntercept?.enabled !== false && ownerInterceptService.hasOwnerActivity(chatId)) {
          log("INFO", `[OwnerIntercept] Owner messaged during safe mode delay - aborting send`);
          return false;
        }
        await chat.sendStateTyping();
        await this.sleep(Math.min(messageText.length * 30, 3e3));
        if (settings.ownerIntercept?.enabled !== false && ownerInterceptService.hasOwnerActivity(chatId)) {
          log("INFO", `[OwnerIntercept] Owner messaged during typing simulation - aborting send`);
          return false;
        }
      }
      let sentMsg;
      if (i === 0 && replyMode === "quote") {
        this.markAutomatedOutgoing(chatId);
        sentMsg = await msg.reply(messageText);
      } else {
        this.markAutomatedOutgoing(chatId);
        sentMsg = await chat.sendMessage(messageText);
      }
      log("INFO", `Sent reply ${i + 1}/${messages.length}`);
      try {
        await analyticsService.trackMessage(
          sentMsg.id._serialized,
          "sent",
          this.normalizeContactId(chatId),
          void 0,
          messageText,
          true,
          messageText
        );
      } catch (statsError) {
        log("ERROR", `Failed to update stats: ${statsError}`);
      }
    }
    return true;
  }
  splitMessage(text) {
    const MAX_BUBBLE_LENGTH = 500;
    if (text.length <= MAX_BUBBLE_LENGTH) return [text];
    const sentences = text.split(/(?<=[.!?])\s+/);
    const messages = [];
    let current = "";
    for (const sentence of sentences) {
      const nextChunk = current ? `${current} ${sentence}` : sentence;
      if (nextChunk.length > MAX_BUBBLE_LENGTH && messages.length < 2) {
        if (current) messages.push(current.trim());
        current = sentence;
      } else {
        current = nextChunk;
      }
    }
    if (current) messages.push(current.trim());
    return messages.slice(0, 3);
  }
  randomDelay(minSec, maxSec) {
    return (Math.random() * (maxSec - minSec) + minSec) * 1e3;
  }
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  broadcastToRenderer(channel, data) {
    const windows = electron.BrowserWindow.getAllWindows();
    windows.forEach((win) => {
      win.webContents.send(channel, data);
    });
  }
  // ============ Public API ============
  async start() {
    if (this.startPromise) {
      return this.startPromise;
    }
    if (this.status !== "disconnected" && this.status !== "error") {
      log("DEBUG", `Start requested while WhatsApp client is already ${this.status}`);
      return;
    }
    this.startPromise = this.doStart();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }
  async stop() {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    this.stopPromise = this.doStop();
    try {
      await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }
  getStatus() {
    return this.status;
  }
  getQRCode() {
    return this.qrCodeDataUrl;
  }
  async getContacts() {
    if (!this.client || this.status !== "connected") return [];
    return await this.client.getContacts();
  }
  async getDrafts() {
    return await getDrafts();
  }
  async sendDraft(draftId, editedText) {
    const drafts = await getDrafts();
    const draft = drafts.find((d) => d.id === draftId);
    if (!draft || !this.client) return false;
    if (draft.status !== "draft") {
      log("WARN", `Approval item ${draftId} is skipped and cannot be sent`);
      return false;
    }
    try {
      const threadState = await threadLifecycleService.getState(draft.contactNumber);
      if (threadState.status === "dead") {
        log("WARN", `Draft ${draftId} belongs to dead thread ${draft.contactNumber}; blocking send`);
        return false;
      }
      const text = editedText || draft.proposedReply;
      let chat;
      try {
        chat = await this.client.getChatById(draft.chatId);
      } catch (chatError) {
        log("WARN", `Chat ${draft.chatId} no longer exists or is inaccessible: ${chatError}`);
        await removeDraft(draftId);
        return false;
      }
      await chat.sendMessage(text);
      await threadLifecycleService.recordOwnerOutgoing(draft.contactNumber, Date.now());
      try {
        const settings = await getSettings();
        if (settings.conversationMemory?.enabled !== false) {
          await embedMessage(draft.contactNumber, "owner", text);
        }
      } catch (embedError) {
        log("WARN", `Failed to embed draft reply: ${embedError}`);
      }
      const currentDrafts = await getDrafts();
      if (!currentDrafts.find((d) => d.id === draftId)) {
        log("WARN", `Draft ${draftId} was already removed by another process`);
      } else {
        await removeDraft(draftId);
      }
      try {
        await incrementStats({ messagesSent: 1, timeSavedMinutes: 1 });
      } catch (statsError) {
        log("ERROR", `Failed to update stats: ${statsError}`);
      }
      const event = {
        // using 'any' to avoid circular dep or full type import if not easy
        contactId: draft.contactNumber + "@c.us",
        contactName: draft.contactName,
        messageCount: 1,
        // approximate
        aggregatedPrompt: draft.query,
        reply: text,
        // The reply that was sent
        costSaved: 0,
        timestamp: Date.now(),
        status: "sent",
        error: void 0
      };
      this.broadcastToRenderer(IPC_CHANNELS.ON_QUEUE_PROCESSED, event);
      log("INFO", `Draft ${draftId} sent successfully`);
      return true;
    } catch (error) {
      log("ERROR", `Failed to send draft: ${error}`);
      return false;
    }
  }
  async discardDraft(draftId) {
    try {
      const drafts = await getDrafts();
      if (!drafts.find((d) => d.id === draftId)) {
        log("WARN", `Draft ${draftId} not found, may have been already removed`);
        return false;
      }
      await removeDraft(draftId);
      log("INFO", `Draft ${draftId} discarded`);
      return true;
    } catch (error) {
      log("ERROR", `Failed to discard draft: ${error}`);
      return false;
    }
  }
  async editDraft(draftId, newText) {
    try {
      const drafts = await getDrafts();
      const draft = drafts.find((d) => d.id === draftId);
      if (!draft) {
        log("WARN", `Draft ${draftId} not found for editing`);
        return false;
      }
      if (draft.status !== "draft") {
        log("WARN", `Approval item ${draftId} is skipped and cannot be edited`);
        return false;
      }
      await updateDraft(draftId, { proposedReply: newText });
      return true;
    } catch (error) {
      log("ERROR", `Failed to edit draft: ${error}`);
      return false;
    }
  }
  async doStart() {
    if (this.stopPromise) {
      await this.stopPromise;
    }
    if (!this.client || this.needsClientReset) {
      await this.recreateClient();
    }
    log("INFO", "Starting WhatsApp client...");
    log("INFO", "Launching Chromium browser (this may take 30-60 seconds on first run)...");
    this.status = "connecting";
    this.qrCodeDataUrl = null;
    this.connectionProbeId++;
    try {
      await this.client?.initialize();
      this.isRunning = true;
      this.needsClientReset = false;
      log("INFO", "WhatsApp client initialized successfully");
    } catch (error) {
      this.isRunning = false;
      this.status = "disconnected";
      this.needsClientReset = true;
      log("ERROR", `Failed to initialize WhatsApp client: ${error}`);
      throw error;
    }
  }
  async doStop() {
    log("INFO", "Stopping WhatsApp client...");
    this.isRunning = false;
    this.status = "disconnected";
    this.qrCodeDataUrl = null;
    this.needsClientReset = false;
    this.connectionProbeId++;
    this.stopUnreadPolling();
    if (!this.client) {
      return;
    }
    this.client.removeAllListeners();
    try {
      await this.client.destroy();
    } catch (error) {
      log("WARN", `Failed to destroy WhatsApp client cleanly: ${error}`);
    } finally {
      this.client = null;
    }
  }
  async recreateClient() {
    if (this.client) {
      this.client.removeAllListeners();
      try {
        await this.client.destroy();
      } catch (error) {
        log("WARN", `Failed to reset previous WhatsApp client cleanly: ${error}`);
      }
    }
    this.client = null;
    this.needsClientReset = false;
    this.initClient();
  }
  async startConnectionProbe() {
    const probeId = ++this.connectionProbeId;
    for (let attempt = 1; attempt <= 12; attempt++) {
      if (probeId !== this.connectionProbeId || !this.client || this.status === "disconnected") {
        return;
      }
      try {
        const state = await this.client.getState().catch(() => null);
        if (state === "CONNECTED") {
          log("INFO", `WhatsApp connection probe succeeded via state=${state}`);
          this.markConnected("probe");
          return;
        }
        if (state) {
          log("DEBUG", `WhatsApp connection probe attempt ${attempt}: state=${state}`);
        }
        if (attempt >= 3) {
          const contacts = await this.client.getContacts().catch(() => null);
          if (contacts) {
            log("INFO", `WhatsApp connection probe succeeded via contacts (${contacts.length})`);
            this.markConnected("probe");
            return;
          }
        }
      } catch (error) {
        log("DEBUG", `WhatsApp connection probe attempt ${attempt} failed: ${error}`);
      }
      await this.sleep(2e3);
    }
    if (probeId === this.connectionProbeId && this.status === "connecting") {
      log("WARN", "WhatsApp authenticated but readiness probe did not complete; keeping UI in connecting state");
    }
  }
  markConnected(source) {
    if (this.status === "connected") {
      return;
    }
    log("INFO", source === "ready" ? "WhatsApp client is ready!" : "WhatsApp client marked connected via fallback probe");
    this.status = "connected";
    this.connectedAtMs = Date.now();
    this.qrCodeDataUrl = null;
    this.startUnreadPolling();
    this.broadcastToRenderer(IPC_CHANNELS.ON_READY, true);
  }
  startUnreadPolling() {
    if (this.unreadPollTimer) {
      return;
    }
    this.unreadPollTimer = setInterval(() => {
      void this.pollUnreadMessages();
    }, 4e3);
  }
  stopUnreadPolling() {
    if (this.unreadPollTimer) {
      clearInterval(this.unreadPollTimer);
      this.unreadPollTimer = null;
    }
  }
  async pollUnreadMessages() {
    if (!this.client || !this.isRunning || this.status !== "connected") {
      return;
    }
    try {
      const settings = await getSettings();
      const shouldReplyToUnreadBacklog = settings.replyToUnreadBacklog === true;
      const chats = await this.client.getChats();
      const unreadChats = chats.filter((chat) => {
        if (!chat || !chat.id?._serialized) return false;
        if (chat.id._serialized.includes("@g.us")) return false;
        return (chat.unreadCount || 0) > 0;
      });
      for (const chat of unreadChats) {
        const unreadCount = Math.max(1, Math.min(chat.unreadCount || 1, 10));
        const messages = await chat.fetchMessages({ limit: unreadCount + 5 });
        const unreadMessages = messages.filter((msg) => !msg.fromMe).slice(-unreadCount);
        const eligibleMessages = unreadMessages.filter(
          (msg) => shouldReplyToUnreadBacklog || this.isUnreadFallbackMessageEligible(msg)
        );
        for (const msg of eligibleMessages) {
          if (!this.registerSeenMessage(msg.id._serialized)) {
            continue;
          }
          log("DEBUG", `Fallback unread poll captured message ${msg.id._serialized}`);
          await this.handleIncomingMessage(msg);
        }
      }
    } catch (error) {
      log("DEBUG", `Unread polling failed: ${error}`);
    }
  }
  isUnreadFallbackMessageEligible(msg) {
    const messageTimestampMs = typeof msg.timestamp === "number" ? msg.timestamp * 1e3 : 0;
    if (!messageTimestampMs || !this.connectedAtMs) {
      return false;
    }
    return messageTimestampMs >= this.connectedAtMs;
  }
  registerSeenMessage(messageId) {
    if (!messageId) {
      return false;
    }
    if (this.seenMessageIds.has(messageId)) {
      return false;
    }
    this.seenMessageIds.add(messageId);
    this.seenMessageOrder.push(messageId);
    if (this.seenMessageOrder.length > 2e3) {
      const oldest = this.seenMessageOrder.shift();
      if (oldest) {
        this.seenMessageIds.delete(oldest);
      }
    }
    return true;
  }
}
dotenv.config({ path: path$1.resolve(process.cwd(), ".env.local") });
exports.mainWindow = null;
let tray = null;
exports.whatsappClient = null;
let isQuitting = false;
const hasSingleInstanceLock = electron.app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  electron.app.quit();
}
function createWindow() {
  exports.mainWindow = new electron.BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#0f172a",
    icon: path$1.join(__dirname, "../../resources/icon.png"),
    webPreferences: {
      preload: path$1.join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  exports.mainWindow.on("ready-to-show", () => {
    exports.mainWindow?.show();
  });
  exports.mainWindow.webContents.setWindowOpenHandler((details) => {
    electron.shell.openExternal(details.url);
    return { action: "deny" };
  });
  analyticsService.setBroadcast((channel, data) => {
    if (exports.mainWindow && !exports.mainWindow.isDestroyed()) {
      exports.mainWindow.webContents.send(channel, data);
    }
  });
  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    exports.mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    exports.mainWindow.loadFile(path$1.join(__dirname, "../renderer/index.html"));
  }
  exports.mainWindow.on("close", (e) => {
    if (!is.dev && !isQuitting) {
      e.preventDefault();
      exports.mainWindow?.hide();
    }
  });
}
function createTray() {
  const iconPath = path$1.join(__dirname, "../../resources/icon.png");
  const icon = electron.nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new electron.Tray(icon);
  const contextMenu = electron.Menu.buildFromTemplate([
    {
      label: "Open JStarReplyBot",
      click: () => exports.mainWindow?.show()
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        electron.app.quit();
      }
    }
  ]);
  tray.setToolTip("JStarReplyBot");
  tray.setContextMenu(contextMenu);
  tray.on("double-click", () => exports.mainWindow?.show());
}
electron.app.whenReady().then(async () => {
  electronApp.setAppUserModelId("com.jstar.replybot");
  electron.app.on("browser-window-created", (_, window2) => {
    optimizer.watchWindowShortcuts(window2);
  });
  await initDatabase();
  log("INFO", "Database initialized");
  exports.whatsappClient = new WhatsAppClient();
  log("INFO", "WhatsApp client initialized");
  registerIpcHandlers(exports.whatsappClient);
  log("INFO", "IPC handlers registered (v2 with Catalog)");
  createWindow();
  if (!is.dev) {
    createTray();
  }
  try {
    log("INFO", "Auto-starting WhatsApp client...");
    await exports.whatsappClient.start();
  } catch (error) {
    log("WARN", `Auto-start failed (may need QR scan): ${error}`);
  }
  electron.app.on("activate", function() {
    if (electron.BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
electron.app.on("second-instance", () => {
  if (!exports.mainWindow) return;
  if (exports.mainWindow.isMinimized()) {
    exports.mainWindow.restore();
  }
  exports.mainWindow.show();
  exports.mainWindow.focus();
});
electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    electron.app.quit();
  }
});
electron.app.on("before-quit", async () => {
  log("INFO", "Application quitting, cleaning up...");
  tray?.destroy();
  tray = null;
  if (exports.whatsappClient) {
    try {
      await exports.whatsappClient.stop();
      log("INFO", "WhatsApp client stopped successfully");
    } catch (error) {
      log("ERROR", `Error stopping WhatsApp client: ${error}`);
    }
  }
});
const index = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  get mainWindow() {
    return exports.mainWindow;
  },
  get whatsappClient() {
    return exports.whatsappClient;
  }
}, Symbol.toStringTag, { value: "Module" }));
