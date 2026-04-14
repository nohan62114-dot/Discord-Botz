import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export interface UserData {
  xp: number;
  level: number;
  lastMessage: number;
  warnings: { reason: string; date: string; moderator: string }[];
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
}

export interface ServerConfig {
  logChannelId?: string;
  levelUpChannelId?: string;
  levelRoles: { level: number; roleId: string }[];
  mutedRoleId?: string;
}

export interface Database {
  users: Record<string, Record<string, UserData>>;
  giveaways: Record<string, GiveawayData>;
  servers: Record<string, ServerConfig>;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function load(): Database {
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    return { users: {}, giveaways: {}, servers: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
  } catch {
    return { users: {}, giveaways: {}, servers: {} };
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
    db.users[guildId][userId] = { xp: 0, level: 0, lastMessage: 0, warnings: [] };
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
