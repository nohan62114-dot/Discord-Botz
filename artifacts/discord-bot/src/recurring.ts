import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import { getAllRecurringMessages, saveRecurringMessage } from './data.js';

export function sanitizeContent(text: string): string {
  return text
    .replace(/@everyone/gi, '@\u200beveryone')
    .replace(/@here/gi, '@\u200bhere');
}

export function startRecurringChecker(client: Client): void {
  setInterval(async () => {
    const all = getAllRecurringMessages();
    for (const msg of all) {
      if (!msg.enabled) continue;

      const now = Date.now();
      const nextSendAt = msg.lastSentAt + msg.intervalSeconds * 1000;
      if (now < nextSendAt) continue;

      const channel = client.channels.cache.get(msg.channelId) as TextChannel | undefined;
      if (!channel) continue;

      if (msg.lastMessageId) {
        try {
          const old = await channel.messages.fetch(msg.lastMessageId);
          await old.delete();
        } catch {
          // message already deleted or not found, that's fine
        }
      }

      const safeContent = sanitizeContent(msg.content);
      const safeDesc = msg.embedDescription ? sanitizeContent(msg.embedDescription) : safeContent;
      const safeTitle = msg.embedTitle ? sanitizeContent(msg.embedTitle) : undefined;

      try {
        let sent;
        if (msg.useEmbed) {
          const embed = new EmbedBuilder()
            .setColor(msg.embedColor ?? 0x5865f2)
            .setTimestamp();

          if (safeTitle) embed.setTitle(safeTitle);
          embed.setDescription(safeDesc);

          sent = await channel.send({
            embeds: [embed],
            allowedMentions: { everyone: false, parse: ['users', 'roles'] },
          });
        } else {
          sent = await channel.send({
            content: safeContent,
            allowedMentions: { everyone: false, parse: ['users', 'roles'] },
          });
        }

        msg.lastMessageId = sent.id;
        msg.lastSentAt = now;
        saveRecurringMessage(msg);
      } catch (err) {
        console.error(`[Recurring] Erreur envoi message "${msg.name}" (${msg.id}):`, err);
      }
    }
  }, 5000);
}
