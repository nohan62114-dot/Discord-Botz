export function xpForLevel(level: number): number {
  return Math.floor(100 * Math.pow(level, 1.5));
}

export function levelFromXp(xp: number): number {
  let level = 0;
  while (xp >= xpForLevel(level + 1)) {
    level++;
  }
  return level;
}

export function xpToNextLevel(xp: number, level: number): number {
  return xpForLevel(level + 1) - xp;
}

export function randomXp(): number {
  return Math.floor(Math.random() * 11) + 15;
}

export function buildProgressBar(xp: number, level: number): string {
  const current = xp - xpForLevel(level);
  const needed = xpForLevel(level + 1) - xpForLevel(level);
  const filled = Math.floor((current / needed) * 20);
  const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
  return `[${bar}] ${current}/${needed}`;
}
