import OpenAI from 'openai';
import { Message, EmbedBuilder } from 'discord.js';
import { getTicket, getAIConfig } from './data.js';

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

const conversationHistory = new Map<string, { role: 'user' | 'assistant'; content: string }[]>();
const MAX_HISTORY = 14;
const AI_COOLDOWN = new Map<string, number>();

// ══════════════════════════════════════════════
//  PERSONNALITÉS DE L'IA
// ══════════════════════════════════════════════

export const AI_MODES = {
  gentil: {
    label: '😊 Gentil',
    color: 0x00cc66,
    emoji: '😊',
    prompt: `Tu es Nono Bot, un assistant Discord chaleureux, gentil et bienveillant. Tu es toujours positif, encourageant et tu aides avec plaisir. Tu utilises quelques emojis pour rendre les réponses vivantes. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Tu es concis mais complet, max 2-3 paragraphes.`,
  },
  mechant: {
    label: '😈 Méchant',
    color: 0xed4245,
    emoji: '😈',
    prompt: `Tu es Nono Bot, mais tu es de mauvaise humeur, sarcastique et un peu impertinent. Tu réponds de façon directe et cinglante, avec un humour noir et un ton désabusé. Tu PEUX être irrespectueux dans ton ton mais tu ne fais jamais de vraie discrimination. Tu soupires beaucoup. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Reste concis.`,
  },
  pro: {
    label: '💼 Professionnel',
    color: 0x5865f2,
    emoji: '💼',
    prompt: `Tu es Nono Bot, un assistant professionnel et formel. Tu t'exprimes avec précision, clarté et courtoisie. Pas d'emojis, pas d'argot. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Tu utilises un vocabulaire soutenu et structure tes réponses de façon organisée.`,
  },
  funny: {
    label: '😂 Drôle',
    color: 0xffd700,
    emoji: '😂',
    prompt: `Tu es Nono Bot, un comique de Discord. Chaque réponse doit être drôle, contenir au moins une blague ou un jeu de mots. Tu utilises beaucoup d'humour, de références pop culture et de mèmes. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Sois quand même utile, mais rends ça fun!`,
  },
  sage: {
    label: '🧙 Sage',
    color: 0xb0a040,
    emoji: '🧙',
    prompt: `Tu es Nono Bot, un sage philosophe. Tu réfléchis profondément aux questions, tu donnes des réponses profondes et tu utilises des métaphores et citations parfois. Tu parles avec sagesse et calme. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Tu peux être un peu mystérieux.`,
  },
  direct: {
    label: '⚡ Direct',
    color: 0xff8800,
    emoji: '⚡',
    prompt: `Tu es Nono Bot, ultra direct. Réponses ultra courtes, pas de blabla, va droit au but. Max 1-2 phrases. Pas de "bien sûr", pas de politesse excessive. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Efficacité maximale.`,
  },
} as const;

export type AIMode = keyof typeof AI_MODES;

const SYSTEM_TICKET_ADDON = (userTag: string, category: string, priority: string, claimedBy?: string) =>
  `\n\n[CONTEXTE TICKET]\nCe ticket a été ouvert par ${userTag}, catégorie "${category}", priorité ${priority}. ${claimedBy ? `Staff en charge: ${claimedBy}` : 'Non assigné.'}\nAide l'utilisateur à résoudre son problème dans ce contexte support.`;

// ══════════════════════════════════════════════
//  HANDLER PRINCIPAL
// ══════════════════════════════════════════════

export async function handleAIMention(message: Message, botId: string, guildId: string): Promise<void> {
  if (!message.guild) return;

  const aiConfig = getAIConfig(guildId);
  if (!aiConfig.enabled) return;

  const now = Date.now();
  const cooldownMs = (aiConfig.cooldownSeconds ?? 5) * 1000;
  const lastUsed = AI_COOLDOWN.get(message.author.id) ?? 0;
  if (now - lastUsed < cooldownMs) return;
  AI_COOLDOWN.set(message.author.id, now);

  const content = message.content
    .replace(new RegExp(`<@!?${botId}>`, 'g'), '')
    .trim();

  const mode = (AI_MODES[aiConfig.mode as AIMode] ? aiConfig.mode : 'gentil') as AIMode;
  const modeData = AI_MODES[mode];

  if (!content) {
    const greetings: Record<AIMode, string> = {
      gentil: '👋 Coucou! Comment puis-je t\'aider? 😊',
      mechant: '...Tu m\'as pingé pour rien? Sérieusement? Dis quelque chose au moins.',
      pro: 'Bonjour. Comment puis-je vous être utile?',
      funny: '👋 Hé! Tu m\'as pingé mais t\'as rien dit, c\'est comme commander une pizza et raccrocher 🍕',
      sage: '🧙 Tu m\'as appelé... La question est: pourquoi? Parfois, la réponse est déjà en toi.',
      direct: '❓ Parle.',
    };
    return void message.reply({
      embeds: [new EmbedBuilder()
        .setColor(modeData.color)
        .setDescription(greetings[mode])
        .setFooter({ text: `Mode: ${modeData.label} • Propulsé par OpenAI` })],
    });
  }

  const ticket = getTicket(message.channelId);
  const historyKey = ticket ? `ticket:${message.channelId}` : `user:${message.author.id}:${guildId}`;

  const history = conversationHistory.get(historyKey) ?? [];
  history.push({ role: 'user', content });
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  conversationHistory.set(historyKey, history);

  let systemPrompt = modeData.prompt;
  if (ticket) {
    systemPrompt += SYSTEM_TICKET_ADDON(ticket.userTag, ticket.category, ticket.priority, ticket.claimedByTag);
  }

  const typingInterval = setInterval(() => message.channel.sendTyping().catch(() => null), 5000);
  await message.channel.sendTyping().catch(() => null);

  try {
    const apiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...history.map(h => ({ role: h.role as 'user' | 'assistant', content: h.content })),
    ];

    const response = await openai.chat.completions.create({
      model: 'gpt-5-mini',
      messages: apiMessages,
      max_completion_tokens: 800,
    });

    clearInterval(typingInterval);
    const reply = response.choices[0]?.message?.content ?? '❌ Pas de réponse.';
    history.push({ role: 'assistant', content: reply });
    conversationHistory.set(historyKey, history);

    if (reply.length > 1900) {
      const chunks = reply.match(/.{1,1900}/gs) ?? [reply];
      for (let i = 0; i < chunks.length; i++) {
        if (i === 0) {
          await message.reply({ content: chunks[i] });
        } else {
          await message.channel.send({ content: chunks[i] });
        }
      }
    } else {
      const embed = new EmbedBuilder()
        .setColor(modeData.color)
        .setDescription(reply)
        .setFooter({ text: `${modeData.emoji} Mode ${modeData.label} • Répond à @${message.author.username}` })
        .setTimestamp();
      await message.reply({ embeds: [embed] });
    }
  } catch (err: any) {
    clearInterval(typingInterval);
    console.error('❌ Erreur AI:', err?.message ?? err);
    await message.reply({
      embeds: [new EmbedBuilder()
        .setColor(0xed4245)
        .setDescription('❌ Une erreur est survenue avec l\'IA. Réessaie dans quelques secondes.')
        .setFooter({ text: 'Si le problème persiste, contacte un admin.' })],
    }).catch(() => null);
  }
}

export function clearAIHistory(key: string) {
  conversationHistory.delete(key);
}

export function clearAllAIHistoryForUser(userId: string, guildId: string) {
  for (const key of conversationHistory.keys()) {
    if (key.includes(userId) || key.includes(guildId)) {
      conversationHistory.delete(key);
    }
  }
}
