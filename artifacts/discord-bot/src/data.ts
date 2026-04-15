import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export interface UserData {
  xp: number;
  level: number;
  lastMessage: number;
  warnings: { reason: string; date: string; moderator: string }[];
  joinedAt?: number;
  messageCount?: number;
}

export interface GiveawayData {
  messageId: string;
  channelId: string;
  guildId: string;
  prize: string;
  winnersCount: number;
  endsAt: number;
  ended: boolean;
  entries: string[];
  winners: string[];
  hostId: string;
  description?: string;
  requiredRoleId?: string;
  imageUrl?: string;
  bonusRoles?: { roleId: string; extraEntries: number }[];
}

export interface RecurringMessage {
  id: string;
  guildId: string;
  channelId: string;
  name: string;
  content: string;
  embedTitle?: string;
  embedDescription?: string;
  embedColor?: number;
  useEmbed: boolean;
  intervalSeconds: number;
  enabled: boolean;
  lastSentAt: number;
  lastMessageId?: string;
}

export interface ServerConfig {
  logChannelId?: string;
  levelUpChannelId?: string;
  levelRoles: { level: number; roleId: string }[];
  mutedRoleId?: string;
  autoRoleId?: string;
  suggestionChannelId?: string;
  welcomeChannelId?: string;
  welcomeMessage?: string;
}

export interface SnipeData {
  content: string;
  authorTag: string;
  authorId: string;
  authorAvatar: string;
  timestamp: number;
  channelId: string;
}

export interface MemberEvent {
  userId: string;
  type: 'join' | 'leave';
  timestamp: number;
  memberCount: number;
}

export interface ServerAnalytics {
  memberHistory: MemberEvent[];
  peakMemberCount: number;
  peakTimestamp: number;
  totalJoins: number;
  totalLeaves: number;
}

export interface Ticket {
  id: number;
  channelId: string;
  userId: string;
  userTag: string;
  guildId: string;
  category: string;
  status: 'open' | 'closed';
  claimedBy?: string;
  claimedByTag?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  createdAt: number;
  closedAt?: number;
  closedByTag?: string;
  participants: string[];
  messageLog: { authorTag: string; authorId: string; content: string; timestamp: number }[];
}

export interface TicketConfig {
  panelChannelId?: string;
  panelMessageId?: string;
  logChannelId?: string;
  supportRoleId?: string;
  categoryId?: string;
  categories: string[];
  maxTicketsPerUser: number;
}

export interface AutoDeleteConfig {
  enabled: boolean;
  channelId: string;
  deleteAfterSeconds: number;
  ignoreRoles: string[];
  ignoreBots: boolean;
}

export interface AIConfig {
  mode: 'gentil' | 'mechant' | 'pro' | 'funny' | 'sage' | 'direct';
  enabled: boolean;
  cooldownSeconds: number;
}

export interface Database {
  users: Record<string, Record<string, UserData>>;
  giveaways: Record<string, GiveawayData>;
  servers: Record<string, ServerConfig>;
  analytics: Record<string, ServerAnalytics>;
  snipes: Record<string, SnipeData>;
  suggestions: Record<string, { guildId: string; userId: string; content: string; timestamp: number; status: 'pending' | 'approved' | 'denied' }[]>;
  tickets: Record<string, Ticket>;
  ticketConfigs: Record<string, TicketConfig>;
  ticketCounters: Record<string, number>;
  autoDeleteConfigs: Record<string, AutoDeleteConfig>;
  aiConfigs: Record<string, AIConfig>;
  recurringMessages: Record<string, RecurringMessage>;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function load(): Database {
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    return { users: {}, giveaways: {}, servers: {}, analytics: {}, snipes: {}, suggestions: {} };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
    if (!raw.analytics) raw.analytics = {};
    if (!raw.snipes) raw.snipes = {};
    if (!raw.suggestions) raw.suggestions = {};
    return raw;
  } catch {
    return { users: {}, giveaways: {}, servers: {}, analytics: {}, snipes: {}, suggestions: {} };
  }
}

function save(db: Database) {
  ensureDir();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

export function getUser(guildId: string, userId: string): UserData {
  const db = load();
  if (!db.users[guildId]) db.users[guildId] = {};
  if (!db.users[guildId][userId]) {
    db.users[guildId][userId] = { xp: 0, level: 0, lastMessage: 0, warnings: [], messageCount: 0 };
  }
  return db.users[guildId][userId];
}

export function saveUser(guildId: string, userId: string, data: UserData) {
  const db = load();
  if (!db.users[guildId]) db.users[guildId] = {};
  db.users[guildId][userId] = data;
  save(db);
}

export function getLeaderboard(guildId: string): { userId: string; xp: number; level: number }[] {
  const db = load();
  const guild = db.users[guildId] || {};
  return Object.entries(guild)
    .map(([userId, data]) => ({ userId, xp: data.xp, level: data.level }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 10);
}

export function getServerConfig(guildId: string): ServerConfig {
  const db = load();
  if (!db.servers[guildId]) {
    db.servers[guildId] = { levelRoles: [] };
  }
  return db.servers[guildId];
}

export function saveServerConfig(guildId: string, config: ServerConfig) {
  const db = load();
  db.servers[guildId] = config;
  save(db);
}

export function saveGiveaway(giveaway: GiveawayData) {
  const db = load();
  db.giveaways[giveaway.messageId] = giveaway;
  save(db);
}

export function getGiveaway(messageId: string): GiveawayData | undefined {
  const db = load();
  return db.giveaways[messageId];
}

export function getAllActiveGiveaways(): GiveawayData[] {
  const db = load();
  return Object.values(db.giveaways).filter(g => !g.ended);
}

export function getAllGiveaways(): Record<string, GiveawayData> {
  return load().giveaways;
}

function getAnalyticsRaw(guildId: string): ServerAnalytics {
  const db = load();
  if (!db.analytics[guildId]) {
    db.analytics[guildId] = {
      memberHistory: [],
      peakMemberCount: 0,
      peakTimestamp: Date.now(),
      totalJoins: 0,
      totalLeaves: 0,
    };
  }
  return db.analytics[guildId];
}

export function trackMemberEvent(guildId: string, userId: string, type: 'join' | 'leave', memberCount: number) {
  const db = load();
  if (!db.analytics[guildId]) {
    db.analytics[guildId] = { memberHistory: [], peakMemberCount: 0, peakTimestamp: Date.now(), totalJoins: 0, totalLeaves: 0 };
  }
  const analytics = db.analytics[guildId];

  analytics.memberHistory.push({ userId, type, timestamp: Date.now(), memberCount });
  if (memberCount > analytics.peakMemberCount) {
    analytics.peakMemberCount = memberCount;
    analytics.peakTimestamp = Date.now();
  }

  if (type === 'join') analytics.totalJoins++;
  else analytics.totalLeaves++;

  if (analytics.memberHistory.length > 500) {
    analytics.memberHistory = analytics.memberHistory.slice(-500);
  }

  if (!db.users[guildId]) db.users[guildId] = {};
  if (!db.users[guildId][userId]) {
    db.users[guildId][userId] = { xp: 0, level: 0, lastMessage: 0, warnings: [], messageCount: 0 };
  }
  if (type === 'join') {
    db.users[guildId][userId].joinedAt = Date.now();
  }

  save(db);
}

export function getAnalytics(guildId: string) {
  const db = load();
  const analytics = db.analytics[guildId] || { memberHistory: [], peakMemberCount: 0, peakTimestamp: Date.now(), totalJoins: 0, totalLeaves: 0 };
  const now = Date.now();
  const day = 86400000;

  const last7Days = analytics.memberHistory.filter(e => now - e.timestamp < 7 * day);
  const last30Days = analytics.memberHistory.filter(e => now - e.timestamp < 30 * day);
  const today = analytics.memberHistory.filter(e => now - e.timestamp < day);

  const joins7 = last7Days.filter(e => e.type === 'join').length;
  const leaves7 = last7Days.filter(e => e.type === 'leave').length;
  const joins30 = last30Days.filter(e => e.type === 'join').length;
  const leaves30 = last30Days.filter(e => e.type === 'leave').length;
  const joinsToday = today.filter(e => e.type === 'join').length;
  const leavesToday = today.filter(e => e.type === 'leave').length;

  const current = analytics.memberHistory.at(-1)?.memberCount ?? 0;
  const sevenDaysAgo = analytics.memberHistory.filter(e => now - e.timestamp > 7 * day).at(-1)?.memberCount;
  const growth7 = sevenDaysAgo ? (((current - sevenDaysAgo) / sevenDaysAgo) * 100).toFixed(1) : null;

  const userLeaveJoinMap = new Map<string, { leaves: number; joins: number }>();
  for (const e of analytics.memberHistory) {
    if (!userLeaveJoinMap.has(e.userId)) userLeaveJoinMap.set(e.userId, { leaves: 0, joins: 0 });
    const u = userLeaveJoinMap.get(e.userId)!;
    if (e.type === 'join') u.joins++;
    else u.leaves++;
  }
  const rejoiners = [...userLeaveJoinMap.entries()].filter(([, v]) => v.joins > 1 || (v.joins >= 1 && v.leaves >= 1)).map(([id]) => id);

  return {
    totalJoins: analytics.totalJoins,
    totalLeaves: analytics.totalLeaves,
    peakMemberCount: analytics.peakMemberCount,
    peakTimestamp: analytics.peakTimestamp,
    joins7, leaves7, joins30, leaves30,
    joinsToday, leavesToday,
    growth7,
    rejoiners: rejoiners.slice(0, 5),
    currentCount: current,
  };
}

export function getMemberHistory(guildId: string, userId: string): MemberEvent[] {
  const db = load();
  const analytics = db.analytics[guildId];
  if (!analytics) return [];
  return analytics.memberHistory.filter(e => e.userId === userId);
}

export function getUserJoinedAt(guildId: string, userId: string): number | undefined {
  const db = load();
  return db.users[guildId]?.[userId]?.joinedAt;
}

export function setSnipe(channelId: string, data: SnipeData) {
  const db = load();
  db.snipes[channelId] = data;
  save(db);
}

export function getSnipe(channelId: string): SnipeData | undefined {
  const db = load();
  return db.snipes[channelId];
}

export function addSuggestion(guildId: string, userId: string, content: string): number {
  const db = load();
  if (!db.suggestions[guildId]) db.suggestions[guildId] = [];
  db.suggestions[guildId].push({ guildId, userId, content, timestamp: Date.now(), status: 'pending' });
  save(db);
  return db.suggestions[guildId].length;
}

export function getSuggestions(guildId: string) {
  const db = load();
  return db.suggestions[guildId] || [];
}

// ══════════════════════════════════════════════
//  TICKETS
// ══════════════════════════════════════════════

export function getTicketConfig(guildId: string): TicketConfig {
  const db = load();
  return db.ticketConfigs?.[guildId] ?? { categories: [], maxTicketsPerUser: 1 };
}

export function saveTicketConfig(guildId: string, config: TicketConfig) {
  const db = load();
  if (!db.ticketConfigs) db.ticketConfigs = {};
  db.ticketConfigs[guildId] = config;
  save(db);
}

export function nextTicketId(guildId: string): number {
  const db = load();
  if (!db.ticketCounters) db.ticketCounters = {};
  const n = (db.ticketCounters[guildId] ?? 0) + 1;
  db.ticketCounters[guildId] = n;
  save(db);
  return n;
}

export function saveTicket(ticket: Ticket) {
  const db = load();
  if (!db.tickets) db.tickets = {};
  db.tickets[ticket.channelId] = ticket;
  save(db);
}

export function getTicket(channelId: string): Ticket | undefined {
  const db = load();
  return db.tickets?.[channelId];
}

export function getAllTickets(guildId: string): Ticket[] {
  const db = load();
  if (!db.tickets) return [];
  return Object.values(db.tickets).filter(t => t.guildId === guildId);
}

export function getOpenTicketsByUser(guildId: string, userId: string): Ticket[] {
  const db = load();
  if (!db.tickets) return [];
  return Object.values(db.tickets).filter(t => t.guildId === guildId && t.userId === userId && t.status === 'open');
}

export function deleteTicketData(channelId: string) {
  const db = load();
  if (db.tickets) delete db.tickets[channelId];
  save(db);
}

export function addTicketMessage(channelId: string, entry: { authorTag: string; authorId: string; content: string; timestamp: number }) {
  const db = load();
  if (!db.tickets?.[channelId]) return;
  db.tickets[channelId].messageLog.push(entry);
  save(db);
}

// ══════════════════════════════════════════════
//  AUTO-DELETE CONFIG
// ══════════════════════════════════════════════

export function getAutoDeleteConfig(guildId: string): AutoDeleteConfig | undefined {
  const db = load();
  return db.autoDeleteConfigs?.[guildId];
}

export function saveAutoDeleteConfig(guildId: string, config: AutoDeleteConfig) {
  const db = load();
  if (!db.autoDeleteConfigs) db.autoDeleteConfigs = {};
  db.autoDeleteConfigs[guildId] = config;
  save(db);
}

export function removeAutoDeleteConfig(guildId: string) {
  const db = load();
  if (db.autoDeleteConfigs) {
    delete db.autoDeleteConfigs[guildId];
    save(db);
  }
}

// ══════════════════════════════════════════════
//  AI CONFIG
// ══════════════════════════════════════════════

export function getAIConfig(guildId: string): AIConfig {
  const db = load();
  return db.aiConfigs?.[guildId] ?? { mode: 'gentil', enabled: true, cooldownSeconds: 5 };
}

export function saveAIConfig(guildId: string, config: AIConfig) {
  const db = load();
  if (!db.aiConfigs) db.aiConfigs = {};
  db.aiConfigs[guildId] = config;
  save(db);
}

// ══════════════════════════════════════════════
//  RECURRING MESSAGES
// ══════════════════════════════════════════════

export function getRecurringMessage(id: string): RecurringMessage | undefined {
  const db = load();
  return db.recurringMessages?.[id];
}

export function getAllRecurringMessages(guildId?: string): RecurringMessage[] {
  const db = load();
  const all = Object.values(db.recurringMessages ?? {});
  return guildId ? all.filter(m => m.guildId === guildId) : all;
}

export function saveRecurringMessage(msg: RecurringMessage) {
  const db = load();
  if (!db.recurringMessages) db.recurringMessages = {};
  db.recurringMessages[msg.id] = msg;
  save(db);
}

export function deleteRecurringMessage(id: string) {
  const db = load();
  if (db.recurringMessages) {
    delete db.recurringMessages[id];
    save(db);
  }
}

export function generateRecurringId(): string {
  return `rm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
