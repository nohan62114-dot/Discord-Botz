import { Client, Events, EmbedBuilder, TextChannel, AuditLogEvent, GuildMember, Message } from 'discord.js';
import { getUser, saveUser, getServerConfig } from './data.js';
import { levelFromXp, randomXp } from './levels.js';

const COOLDOWN_MS = 60_000;

async function getLogChannel(client: Client, guildId: string): Promise<TextChannel | null> {
  const config = getServerConfig(guildId);
  if (!config.logChannelId) return null;
  const channel = client.channels.cache.get(config.logChannelId) as TextChannel | undefined;
  return channel || null;
}

export function registerEvents(client: Client): void {
  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || !message.guild) return;

    const guildId = message.guild.id;
    const userId = message.author.id;
    const now = Date.now();

    const userData = getUser(guildId, userId);
    if (now - userData.lastMessage < COOLDOWN_MS) return;

    const oldLevel = userData.level;
    userData.xp += randomXp();
    userData.lastMessage = now;
    const newLevel = levelFromXp(userData.xp);
    userData.level = newLevel;
    saveUser(guildId, userId, userData);

    if (newLevel > oldLevel) {
      const config = getServerConfig(guildId);

      const targetChannelId = config.levelUpChannelId || message.channel.id;
      const targetChannel = client.channels.cache.get(targetChannelId) as TextChannel | undefined;

      if (targetChannel) {
        const levelEmbed = new EmbedBuilder()
          .setColor(0xffd700)
          .setTitle('⬆️ Niveau supérieur!')
          .setDescription(`Bravo ${message.author}! Tu es maintenant **niveau ${newLevel}**! 🎉`)
          .setThumbnail(message.author.displayAvatarURL())
          .setTimestamp();
        await targetChannel.send({ embeds: [levelEmbed] });
      }

      const rolesToAdd = config.levelRoles.filter(lr => lr.level === newLevel);
      for (const lr of rolesToAdd) {
        const role = message.guild!.roles.cache.get(lr.roleId);
        if (role && message.member) {
          await message.member.roles.add(role).catch(() => null);
          if (targetChannel) {
            await targetChannel.send({
              embeds: [new EmbedBuilder()
                .setColor(0x5865f2)
                .setDescription(`🎭 <@${userId}> a obtenu le rôle <@&${role.id}>!`)],
            });
          }
        }
      }
    }
  });

  client.on(Events.MessageDelete, async (message) => {
    if (!message.guild || message.author?.bot) return;
    const log = await getLogChannel(client, message.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🗑️ Message supprimé')
      .addFields(
        { name: 'Auteur', value: message.author ? `${message.author.tag} (<@${message.author.id}>)` : 'Inconnu', inline: true },
        { name: 'Salon', value: `<#${message.channel.id}>`, inline: true },
        { name: 'Contenu', value: message.content || '*Aucun contenu texte*' },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    if (!newMessage.guild || newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return;
    const log = await getLogChannel(client, newMessage.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xffaa00)
      .setTitle('✏️ Message modifié')
      .setURL(newMessage.url)
      .addFields(
        { name: 'Auteur', value: `${newMessage.author!.tag} (<@${newMessage.author!.id}>)`, inline: true },
        { name: 'Salon', value: `<#${newMessage.channel.id}>`, inline: true },
        { name: 'Avant', value: oldMessage.content || '*Vide*' },
        { name: 'Après', value: newMessage.content || '*Vide*' },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
    const log = await getLogChannel(client, member.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('📥 Nouveau membre')
      .setThumbnail(member.user.displayAvatarURL())
      .addFields(
        { name: 'Utilisateur', value: `${member.user.tag} (<@${member.id}>)`, inline: true },
        { name: 'ID', value: member.id, inline: true },
        { name: 'Compte créé', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
        { name: 'Membres', value: `${member.guild.memberCount}`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildMemberRemove, async (member) => {
    const log = await getLogChannel(client, member.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('📤 Membre parti')
      .setThumbnail(member.user.displayAvatarURL())
      .addFields(
        { name: 'Utilisateur', value: `${member.user.tag} (<@${member.id}>)`, inline: true },
        { name: 'ID', value: member.id, inline: true },
        { name: 'Membres restants', value: `${member.guild.memberCount}`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildBanAdd, async (ban) => {
    const log = await getLogChannel(client, ban.guild.id);
    if (!log) return;

    let moderator = 'Inconnu';
    let reason = ban.reason || 'Aucune raison';
    try {
      const auditLogs = await ban.guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 1 });
      const entry = auditLogs.entries.first();
      if (entry && entry.target?.id === ban.user.id) {
        moderator = entry.executor?.tag || 'Inconnu';
        reason = (entry.reason as string) || reason;
      }
    } catch { }

    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle('🔨 Membre banni')
      .setThumbnail(ban.user.displayAvatarURL())
      .addFields(
        { name: 'Utilisateur', value: `${ban.user.tag} (<@${ban.user.id}>)`, inline: true },
        { name: 'Modérateur', value: moderator, inline: true },
        { name: 'Raison', value: reason },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildBanRemove, async (ban) => {
    const log = await getLogChannel(client, ban.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('🔓 Membre débanni')
      .addFields(
        { name: 'Utilisateur', value: `${ban.user.tag} (<@${ban.user.id}>)`, inline: true },
        { name: 'ID', value: ban.user.id, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    const log = await getLogChannel(client, newMember.guild.id);
    if (!log) return;

    const addedRoles = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id));
    const removedRoles = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));

    if (addedRoles.size > 0 || removedRoles.size > 0) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🎭 Rôles modifiés')
        .addFields(
          { name: 'Utilisateur', value: `${newMember.user.tag} (<@${newMember.id}>)`, inline: true },
        );

      if (addedRoles.size > 0) {
        embed.addFields({ name: '✅ Rôles ajoutés', value: addedRoles.map(r => `<@&${r.id}>`).join(', ') });
      }
      if (removedRoles.size > 0) {
        embed.addFields({ name: '❌ Rôles retirés', value: removedRoles.map(r => `<@&${r.id}>`).join(', ') });
      }

      embed.setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }

    if (oldMember.nickname !== newMember.nickname) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📝 Pseudo modifié')
        .addFields(
          { name: 'Utilisateur', value: `${newMember.user.tag} (<@${newMember.id}>)`, inline: true },
          { name: 'Avant', value: oldMember.nickname || '*Aucun*', inline: true },
          { name: 'Après', value: newMember.nickname || '*Aucun*', inline: true },
        )
        .setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }
  });

  client.on(Events.ChannelCreate, async (channel) => {
    if (!('guild' in channel) || !channel.guild) return;
    const log = await getLogChannel(client, channel.guild.id);
    if (!log) return;
    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('📺 Salon créé')
      .addFields({ name: 'Salon', value: `<#${channel.id}> (\`${channel.name}\`)`, inline: true })
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.ChannelDelete, async (channel) => {
    if (!('guild' in channel) || !channel.guild) return;
    const log = await getLogChannel(client, channel.guild.id);
    if (!log) return;
    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🗑️ Salon supprimé')
      .addFields({ name: 'Salon', value: `\`${('name' in channel) ? channel.name : 'inconnu'}\``, inline: true })
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });
}
