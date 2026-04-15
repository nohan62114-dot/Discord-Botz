import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import { getAllRecurringMessages, saveRecurringMessage } from './data.js';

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

      try {
        let sent;
        if (msg.useEmbed) {
          const embed = new EmbedBuilder()
            .setColor(msg.embedColor ?? 0x5865f2)
            .setTimestamp();

          if (msg.embedTitle) embed.setTitle(msg.embedTitle);
          if (msg.embedDescription) embed.setDescription(msg.embedDescription);
          else if (msg.content) embed.setDescription(msg.content);

          sent = await channel.send({
            content: msg.content && !msg.embedDescription ? undefined : undefined,
            embeds: [embed],
          });
        } else {
          sent = await channel.send({ content: msg.content });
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
