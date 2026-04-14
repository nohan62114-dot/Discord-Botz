import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import { getAllActiveGiveaways, getGiveaway, saveGiveaway } from './data.js';

export async function endGiveaway(client: Client, messageId: string): Promise<void> {
  const giveaway = getGiveaway(messageId);
  if (!giveaway || giveaway.ended) return;

  giveaway.ended = true;

  const channel = client.channels.cache.get(giveaway.channelId) as TextChannel | undefined;
  if (!channel) {
    saveGiveaway(giveaway);
    return;
  }

  let msg;
  try {
    msg = await channel.messages.fetch(messageId);
  } catch {
    saveGiveaway(giveaway);
    return;
  }

  const reaction = msg.reactions.cache.get('🎉');
  if (reaction) {
    const users = await reaction.users.fetch();
    giveaway.entries = users.filter(u => !u.bot).map(u => u.id);
  }

  const entries = giveaway.entries.filter(id => id !== giveaway.hostId);
  let winners: string[] = [];

  if (entries.length > 0) {
    const shuffled = [...entries].sort(() => Math.random() - 0.5);
    winners = shuffled.slice(0, Math.min(giveaway.winnersCount, shuffled.length));
  }

  giveaway.winners = winners;
  saveGiveaway(giveaway);

  const endEmbed = new EmbedBuilder()
    .setColor(0x888888)
    .setTitle('🎉 GIVEAWAY TERMINÉ 🎉')
    .setDescription(
      winners.length > 0
        ? `**Prix:** ${giveaway.prize}\n\n🏆 **Gagnant(s):** ${winners.map(id => `<@${id}>`).join(', ')}`
        : `**Prix:** ${giveaway.prize}\n\nAucun gagnant (pas assez de participants).`,
    )
    .setFooter({ text: `Organisé par <@${giveaway.hostId}>` })
    .setTimestamp();

  await msg.edit({ embeds: [endEmbed] });

  if (winners.length > 0) {
    await channel.send({
      content: `🎉 Félicitations ${winners.map(id => `<@${id}>`).join(', ')}! Vous avez gagné **${giveaway.prize}**!`,
    });
  } else {
    await channel.send({ content: `Le giveaway pour **${giveaway.prize}** est terminé, mais personne n'a participé.` });
  }
}

export function startGiveawayChecker(client: Client): void {
  setInterval(async () => {
    const active = getAllActiveGiveaways();
    for (const giveaway of active) {
      if (Date.now() >= giveaway.endsAt) {
        await endGiveaway(client, giveaway.messageId).catch(() => null);
      }
    }
  }, 15000);
}
