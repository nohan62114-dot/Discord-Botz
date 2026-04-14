import OpenAI from 'openai';
import { Message, TextChannel, EmbedBuilder, Client } from 'discord.js';
import { getTicket } from './data.js';

const client = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

const conversationHistory = new Map<string, { role: 'user' | 'assistant'; content: string }[]>();
const MAX_HISTORY = 12;
const AI_COOLDOWN = new Map<string, number>();
const AI_COOLDOWN_MS = 5000;

const SYSTEM_TICKET = `Tu es un assistant de support Discord professionnel, utile et bienveillant. Tu aides les utilisateurs à résoudre leurs problèmes sur le serveur. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Tu es concis, précis et tu guides l'utilisateur étape par étape. Si tu ne sais pas quelque chose, dis-le honnêtement et suggère de contacter le staff.`;

const SYSTEM_GENERAL = `Tu es Nono Bot, un assistant Discord intelligent et sympa. Tu réponds en français sauf si l'utilisateur écrit dans une autre langue. Tu peux aider avec des questions générales, donner des infos, expliquer des concepts, faire des calculs simples, ou juste avoir une conversation amicale. Sois concis (max 2-3 paragraphes), direct, et utilise des emojis avec parcimonie. Tu es sur un serveur Discord et tu parles à des membres de ce serveur.`;

export async function handleAIMention(message: Message, botId: string): Promise<void> {
  if (!message.guild) return;
  const now = Date.now();
  const lastUsed = AI_COOLDOWN.get(message.author.id) ?? 0;
  if (now - lastUsed < AI_COOLDOWN_MS) return;
  AI_COOLDOWN.set(message.author.id, now);

  const content = message.content
    .replace(new RegExp(`<@!?${botId}>`, 'g'), '')
    .trim();

  if (!content) {
    await message.reply({
      embeds: [new EmbedBuilder()
        .setColor(0x5865f2)
        .setDescription('👋 Bonjour! Pose-moi une question ou dis-moi comment je peux t\'aider!')
        .setFooter({ text: 'Propulsé par OpenAI' })],
    });
    return;
  }

  const ticket = getTicket(message.channelId);
  const systemPrompt = ticket ? SYSTEM_TICKET : SYSTEM_GENERAL;
  const historyKey = ticket ? `ticket:${message.channelId}` : `user:${message.author.id}`;

  const history = conversationHistory.get(historyKey) ?? [];
  history.push({ role: 'user', content });
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);

  const typingInterval = setInterval(() => {
    message.channel.sendTyping().catch(() => null);
  }, 5000);
  await message.channel.sendTyping().catch(() => null);

  try {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...history.map(h => ({ role: h.role, content: h.content })),
    ];

    if (ticket) {
      messages.splice(1, 0, {
        role: 'system',
        content: `Ce ticket a été ouvert par ${ticket.userTag} dans la catégorie "${ticket.category}". Priorité: ${ticket.priority}. ${ticket.claimedBy ? `Staff en charge: <@${ticket.claimedBy}>` : 'Non assigné.'}`,
      });
    }

    const response = await client.chat.completions.create({
      model: 'gpt-5-mini',
      messages,
      max_completion_tokens: 1024,
    });

    clearInterval(typingInterval);
    const reply = response.choices[0]?.message?.content ?? '❌ Pas de réponse.';
    history.push({ role: 'assistant', content: reply });
    conversationHistory.set(historyKey, history);

    if (reply.length > 1900) {
      const chunks = reply.match(/.{1,1900}/gs) ?? [reply];
      for (const chunk of chunks) {
        await message.reply(chunk);
      }
    } else {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setDescription(reply)
        .setFooter({ text: `🤖 Répond à ${message.author.username} • Propulsé par OpenAI` })
        .setTimestamp();
      await message.reply({ embeds: [embed] });
    }
  } catch (err) {
    clearInterval(typingInterval);
    console.error('❌ Erreur AI:', err);
    await message.reply({
      embeds: [new EmbedBuilder()
        .setColor(0xed4245)
        .setDescription('❌ Désolé, une erreur est survenue. Réessaie dans quelques secondes.')],
    });
  }
}

export function clearAIHistory(key: string) {
  conversationHistory.delete(key);
}
