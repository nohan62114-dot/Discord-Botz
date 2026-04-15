import { Client, EmbedBuilder, TextChannel, Guild } from 'discord.js';
import { getAllActiveGiveaways, getGiveaway, saveGiveaway, GiveawayData } from './data.js';

function parseDurationMs(str: string): number | null {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return value * multipliers[unit];
}

export function buildGiveawayEmbed(giveaway: GiveawayData, guild: Guild | null): EmbedBuilder {
  const timeLeft = giveaway.endsAt - Date.now();
  const isEnded = timeLeft <= 0 || giveaway.ended;
  const participants = giveaway.entries.length;

  const lines: string[] = [];
  if (giveaway.description) lines.push(`📝 ${giveaway.description}\n`);
  lines.push(`🎁 **Prix:** ${giveaway.prize}`);
  lines.push(`🏆 **Gagnants:** ${giveaway.winnersCount}`);
  lines.push(`👥 **Participants:** ${participants}`);
  if (giveaway.requiredRoleId) lines.push(`🔒 **Rôle requis:** <@&${giveaway.requiredRoleId}>`);
  if (giveaway.bonusRoles && giveaway.bonusRoles.length > 0) {
    for (const br of giveaway.bonusRoles) {
      lines.push(`⭐ **Bonus:** <@&${br.roleId}> → +${br.extraEntries} entrées`);
    }
  }
  lines.push(`\n⏱️ ${isEnded ? 'Terminé' : `Fin: <t:${Math.floor(giveaway.endsAt / 1000)}:R>`}`);
  if (!isEnded) lines.push(`\nRéagis avec 🎉 pour participer!`);

  return new EmbedBuilder()
    .setColor(isEnded ? 0x888888 : 0xff6b6b)
    .setTitle(`🎉 GIVEAWAY${isEnded ? ' — TERMINÉ' : ''} 🎉`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: `Organisé par: ${guild?.members.cache.get(giveaway.hostId)?.user.tag ?? `<@${giveaway.hostId}>`}` })
    .setTimestamp(isEnded ? Date.now() : giveaway.endsAt);
}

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
    let rawEntries = users.filter(u => !u.bot).map(u => u.id);

    if (giveaway.requiredRoleId) {
      const guild = channel.guild;
      const filteredEntries: string[] = [];
      for (const userId of rawEntries) {
        try {
          const member = await guild.members.fetch(userId).catch(() => null);
          if (member?.roles.cache.has(giveaway.requiredRoleId!)) {
            filteredEntries.push(userId);
          }
        } catch { /* skip */ }
      }
      rawEntries = filteredEntries;
    }

    let weightedEntries: string[] = [...rawEntries];
    if (giveaway.bonusRoles && giveaway.bonusRoles.length > 0) {
      const guild = channel.guild;
      for (const userId of rawEntries) {
        try {
          const member = await guild.members.fetch(userId).catch(() => null);
          if (!member) continue;
          for (const bonus of giveaway.bonusRoles!) {
            if (member.roles.cache.has(bonus.roleId)) {
              for (let i = 0; i < bonus.extraEntries; i++) {
                weightedEntries.push(userId);
              }
            }
          }
        } catch { /* skip */ }
      }
    }

    giveaway.entries = rawEntries;
    const entries = weightedEntries.filter(id => id !== giveaway.hostId);

    let winners: string[] = [];
    if (entries.length > 0) {
      const shuffled = [...entries].sort(() => Math.random() - 0.5);
      const seen = new Set<string>();
      for (const id of shuffled) {
        if (!seen.has(id)) {
          seen.add(id);
          winners.push(id);
        }
        if (winners.length >= giveaway.winnersCount) break;
      }
    }

    giveaway.winners = winners;
  }

  saveGiveaway(giveaway);

  const guild = channel.guild;
  const endEmbed = new EmbedBuilder()
    .setColor(0x888888)
    .setTitle('🎉 GIVEAWAY TERMINÉ 🎉')
    .setDescription([
      giveaway.description ? `📝 ${giveaway.description}\n` : '',
      `🎁 **Prix:** ${giveaway.prize}`,
      `👥 **Participants:** ${giveaway.entries.length}`,
      giveaway.requiredRoleId ? `🔒 **Rôle requis:** <@&${giveaway.requiredRoleId}>` : '',
      `\n${giveaway.winners.length > 0
        ? `🏆 **Gagnant(s):** ${giveaway.winners.map(id => `<@${id}>`).join(', ')}`
        : '😢 **Aucun gagnant** — pas assez de participants éligibles.'
      }`,
    ].filter(Boolean).join('\n'))
    .setFooter({ text: `Organisé par: ${guild.members.cache.get(giveaway.hostId)?.user.tag ?? `<@${giveaway.hostId}>`}` })
    .setTimestamp();

  await msg.edit({ embeds: [endEmbed] });

  if (giveaway.winners.length > 0) {
    await channel.send({
      content: `🎉 Félicitations ${giveaway.winners.map(id => `<@${id}>`).join(', ')}!\nVous avez gagné **${giveaway.prize}**! 🏆`,
      embeds: [new EmbedBuilder()
        .setColor(0xffd700)
        .setTitle('🏆 Félicitations!')
        .setDescription(`**${giveaway.prize}** remporté par ${giveaway.winners.map(id => `<@${id}>`).join(', ')}\n\nContactez <@${giveaway.hostId}> pour récupérer votre prix.`)
        .setTimestamp()],
    });
  } else {
    const reason = giveaway.requiredRoleId
      ? `Aucun participant n'avait le rôle <@&${giveaway.requiredRoleId}> requis.`
      : 'Personne n\'a participé.';
    await channel.send({
      embeds: [new EmbedBuilder()
        .setColor(0xed4245)
        .setTitle('❌ Giveaway sans gagnant')
        .setDescription(`Le giveaway pour **${giveaway.prize}** est terminé.\n${reason}`)
        .setTimestamp()],
    });
  }
}

export function startGiveawayChecker(client: Client): void {
  setInterval(async () => {
    const active = getAllActiveGiveaways();
    for (const giveaway of active) {
      if (Date.now() >= giveaway.endsAt) {
        await endGiveaway(client, giveaway.messageId).catch(err =>
          console.error(`[Giveaway] Erreur fin giveaway ${giveaway.messageId}:`, err),
        );
      }
    }
  }, 10000);
}
