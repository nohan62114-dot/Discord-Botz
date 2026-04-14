import {
  Client, Events, EmbedBuilder, TextChannel, AuditLogEvent,
  GuildMember, VoiceState, ChannelType, Role, GuildChannel,
} from 'discord.js';
import { getUser, saveUser, getServerConfig, trackMemberEvent, getUserJoinedAt, getMemberHistory, setSnipe } from './data.js';
import { levelFromXp, randomXp } from './levels.js';

const COOLDOWN_MS = 60_000;

function timeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const s = Math.floor(diff / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (s < 5) return 'à l\'instant';
  if (s < 60) return `il y a ${s} seconde${s > 1 ? 's' : ''}`;
  if (m < 60) return `il y a ${m} minute${m > 1 ? 's' : ''}`;
  if (h < 24) return `il y a ${h} heure${h > 1 ? 's' : ''}`;
  return `il y a ${d} jour${d > 1 ? 's' : ''}`;
}

function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}j ${h % 24}h ${m % 60}min`;
  if (h > 0) return `${h}h ${m % 60}min`;
  if (m > 0) return `${m}min ${s % 60}s`;
  return `${s}s`;
}

function accountAge(createdTimestamp: number): string {
  const d = Math.floor((Date.now() - createdTimestamp) / 86400000);
  if (d < 1) return '⚠️ Moins de 24h';
  if (d < 7) return `⚠️ ${d} jours`;
  if (d < 30) return `${d} jours`;
  const months = Math.floor(d / 30);
  if (months < 12) return `${months} mois`;
  return `${Math.floor(d / 365)} an${Math.floor(d / 365) > 1 ? 's' : ''}`;
}

function growthBar(pct: number): string {
  const abs = Math.min(Math.abs(Math.round(pct)), 20);
  const bar = '█'.repeat(abs) + '░'.repeat(20 - abs);
  return `[${bar}]`;
}

async function getLogChannel(client: Client, guildId: string): Promise<TextChannel | null> {
  const config = getServerConfig(guildId);
  if (!config.logChannelId) return null;
  const channel = client.channels.cache.get(config.logChannelId) as TextChannel | undefined;
  return channel || null;
}

function truncate(str: string, max = 1024): string {
  if (!str) return '*Vide*';
  return str.length > max ? str.slice(0, max - 3) + '...' : str;
}

export function registerEvents(client: Client): void {

  // ══════════════════════════════════════════════
  //  SYSTÈME DE NIVEAUX
  // ══════════════════════════════════════════════
  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || !message.guild) return;

    const guildId = message.guild.id;
    const userId = message.author.id;
    const now = Date.now();

    const userData = getUser(guildId, userId);
    userData.messageCount = (userData.messageCount ?? 0) + 1;

    if (now - userData.lastMessage >= COOLDOWN_MS) {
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
            .setFooter({ text: `${timeAgo(now)}` })
            .setTimestamp();
          await targetChannel.send({ embeds: [levelEmbed] });
        }

        const rolesToAdd = config.levelRoles.filter(lr => lr.level === newLevel);
        for (const lr of rolesToAdd) {
          const role = message.guild!.roles.cache.get(lr.roleId);
          if (role && message.member) {
            await message.member.roles.add(role).catch(() => null);
            const targetChannel2 = client.channels.cache.get(config.levelUpChannelId || message.channel.id) as TextChannel | undefined;
            if (targetChannel2) {
              await targetChannel2.send({
                embeds: [new EmbedBuilder()
                  .setColor(0x5865f2)
                  .setDescription(`🎭 <@${userId}> a obtenu le rôle <@&${role.id}>!`)],
              });
            }
          }
        }
      } else {
        saveUser(guildId, userId, userData);
      }
    } else {
      saveUser(guildId, userId, userData);
    }
  });

  // ══════════════════════════════════════════════
  //  MESSAGES SUPPRIMÉS
  // ══════════════════════════════════════════════
  client.on(Events.MessageDelete, async (message) => {
    if (!message.guild || message.author?.bot) return;

    if (message.content && message.author) {
      setSnipe(message.channel.id, {
        content: message.content,
        authorTag: message.author.tag,
        authorId: message.author.id,
        authorAvatar: message.author.displayAvatarURL(),
        timestamp: message.createdTimestamp,
        channelId: message.channel.id,
      });
    }

    const log = await getLogChannel(client, message.guild.id);
    if (!log) return;

    const sentAt = message.createdTimestamp;
    const deletedAt = Date.now();
    const timeSinceSent = duration(deletedAt - sentAt);
    const attachments = message.attachments.size;
    const embeds = message.embeds.length;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🗑️ Message supprimé')
      .addFields(
        { name: '👤 Auteur', value: message.author ? `${message.author.tag}\n<@${message.author.id}>` : 'Inconnu', inline: true },
        { name: '📺 Salon', value: `<#${message.channel.id}>`, inline: true },
        { name: '⏱️ Envoyé', value: `<t:${Math.floor(sentAt / 1000)}:T>\n*(${timeSinceSent} avant suppression)*`, inline: true },
        { name: '📝 Contenu', value: truncate(message.content || '*Aucun texte*') },
      );

    if (attachments > 0) embed.addFields({ name: '📎 Pièces jointes', value: `${attachments} fichier(s)`, inline: true });
    if (embeds > 0) embed.addFields({ name: '🖼️ Embeds', value: `${embeds}`, inline: true });

    embed
      .setFooter({ text: `Supprimé ${timeAgo(deletedAt)} • ID: ${message.id}` })
      .setTimestamp();

    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  MESSAGES SUPPRIMÉS EN MASSE
  // ══════════════════════════════════════════════
  client.on(Events.MessageBulkDelete, async (messages, channel) => {
    if (!('guild' in channel) || !channel.guild) return;
    const log = await getLogChannel(client, channel.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle('🗑️🗑️ Suppression massive de messages')
      .addFields(
        { name: '🔢 Nombre', value: `**${messages.size}** messages`, inline: true },
        { name: '📺 Salon', value: `<#${channel.id}>`, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
      )
      .setFooter({ text: timeAgo(Date.now()) })
      .setTimestamp();

    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  MESSAGES MODIFIÉS
  // ══════════════════════════════════════════════
  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    if (!newMessage.guild || newMessage.author?.bot) return;
    if (oldMessage.content === newMessage.content) return;
    const log = await getLogChannel(client, newMessage.guild.id);
    if (!log) return;

    const editedAt = Date.now();
    const sentAt = newMessage.createdTimestamp;
    const timeSinceSent = duration(editedAt - sentAt);

    const embed = new EmbedBuilder()
      .setColor(0xffaa00)
      .setTitle('✏️ Message modifié')
      .setURL(newMessage.url)
      .addFields(
        { name: '👤 Auteur', value: `${newMessage.author!.tag}\n<@${newMessage.author!.id}>`, inline: true },
        { name: '📺 Salon', value: `<#${newMessage.channel.id}>`, inline: true },
        { name: '⏱️ Modifié', value: `${timeSinceSent} après l\'envoi`, inline: true },
        { name: '❌ Avant', value: truncate(oldMessage.content || '*Vide*', 512) },
        { name: '✅ Après', value: truncate(newMessage.content || '*Vide*', 512) },
      )
      .setFooter({ text: `Modifié ${timeAgo(editedAt)} • ID: ${newMessage.id}` })
      .setTimestamp();

    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  MEMBRE REJOINT — avec analytiques
  // ══════════════════════════════════════════════
  client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
    const guildId = member.guild.id;
    const memberCount = member.guild.memberCount;

    const history = getMemberHistory(guildId, member.id);
    const previousLeave = history.filter(e => e.type === 'leave').at(-1);
    const isRejoining = previousLeave !== undefined;

    const previousCount = history.at(-1)?.memberCount;
    const growthPct = previousCount ? ((memberCount - previousCount) / previousCount * 100) : null;

    trackMemberEvent(guildId, member.id, 'join', memberCount);

    const log = await getLogChannel(client, guildId);
    if (!log) return;

    const age = accountAge(member.user.createdTimestamp);
    const isNew = (Date.now() - member.user.createdTimestamp) < 7 * 86400000;

    const embed = new EmbedBuilder()
      .setColor(isRejoining ? 0xffaa00 : 0x00cc66)
      .setTitle(isRejoining ? '🔄 Membre revenu' : '📥 Nouveau membre')
      .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
        { name: '🆔 ID', value: member.id, inline: true },
        { name: '👥 Membre n°', value: `**${memberCount}**`, inline: true },
        { name: '📅 Compte créé', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:D>\n*(${age})*`, inline: true },
        { name: '⏱️ Rejoint', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
      );

    if (isNew) {
      embed.addFields({ name: '⚠️ Compte récent', value: age, inline: true });
    }

    if (growthPct !== null) {
      const sign = growthPct >= 0 ? '+' : '';
      embed.addFields({
        name: '📈 Croissance du serveur',
        value: `${growthPct >= 0 ? '📈' : '📉'} **${sign}${growthPct.toFixed(2)}%** depuis le dernier événement\n${growthBar(growthPct)}`,
      });
    }

    if (isRejoining && previousLeave) {
      const awayDuration = duration(Date.now() - previousLeave.timestamp);
      embed.addFields({ name: '🔄 Absence', value: `Absent depuis **${awayDuration}**` });
    }

    embed.setFooter({ text: `${timeAgo(Date.now())}` }).setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);

    const config2 = getServerConfig(guildId);
    if (config2.autoRoleId) {
      const role = member.guild.roles.cache.get(config2.autoRoleId);
      if (role) await member.roles.add(role).catch(() => null);
    }

    if (config2.welcomeChannelId) {
      const welcomeChannel = client.channels.cache.get(config2.welcomeChannelId) as TextChannel | undefined;
      if (welcomeChannel) {
        const msg = (config2.welcomeMessage || 'Bienvenue sur le serveur {user}! 🎉')
          .replace('{user}', `<@${member.id}>`)
          .replace('{username}', member.user.username)
          .replace('{server}', member.guild.name)
          .replace('{count}', String(member.guild.memberCount));
        const welcomeEmbed = new EmbedBuilder()
          .setColor(0x00cc66)
          .setDescription(msg)
          .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
          .setTimestamp();
        await welcomeChannel.send({ embeds: [welcomeEmbed] }).catch(() => null);
      }
    }
  });

  // ══════════════════════════════════════════════
  //  MEMBRE PARTI — avec analytiques
  // ══════════════════════════════════════════════
  client.on(Events.GuildMemberRemove, async (member) => {
    const guildId = member.guild.id;
    const memberCount = member.guild.memberCount;

    const joinedAt = getUserJoinedAt(guildId, member.id) || member.joinedTimestamp || Date.now();
    const timeOnServer = duration(Date.now() - joinedAt);

    const history = getMemberHistory(guildId, member.id);
    const previousCount = history.at(-1)?.memberCount;
    const growthPct = previousCount ? ((memberCount - previousCount) / previousCount * 100) : null;
    const joinCount = history.filter(e => e.type === 'join').length;

    trackMemberEvent(guildId, member.id, 'leave', memberCount);

    const log = await getLogChannel(client, guildId);
    if (!log) return;

    const roles = member.roles.cache
      .filter(r => r.id !== guildId)
      .map(r => `<@&${r.id}>`)
      .join(', ') || '*Aucun*';

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('📤 Membre parti')
      .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
        { name: '🆔 ID', value: member.id, inline: true },
        { name: '👥 Membres restants', value: `**${memberCount}**`, inline: true },
        { name: '📅 Rejoint le', value: member.joinedAt ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:D>` : 'Inconnu', inline: true },
        { name: '⏳ Temps passé', value: `**${timeOnServer}**`, inline: true },
        { name: '🔄 Fois qu\'il a rejoint', value: `${joinCount} fois`, inline: true },
        { name: '🎭 Rôles', value: truncate(roles, 512) },
      );

    if (growthPct !== null) {
      const sign = growthPct >= 0 ? '+' : '';
      embed.addFields({
        name: '📉 Impact sur le serveur',
        value: `${growthPct >= 0 ? '📈' : '📉'} **${sign}${growthPct.toFixed(2)}%** depuis le dernier événement\n${growthBar(growthPct)}`,
      });
    }

    embed.setFooter({ text: `Parti ${timeAgo(Date.now())}` }).setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  BAN AJOUTÉ
  // ══════════════════════════════════════════════
  client.on(Events.GuildBanAdd, async (ban) => {
    const log = await getLogChannel(client, ban.guild.id);
    if (!log) return;

    let moderator = 'Inconnu';
    let reason = ban.reason || 'Aucune raison';
    try {
      const auditLogs = await ban.guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 1 });
      const entry = auditLogs.entries.first();
      if (entry && entry.target?.id === ban.user.id) {
        moderator = entry.executor ? `${entry.executor.tag}\n<@${entry.executor.id}>` : 'Inconnu';
        reason = (entry.reason as string) || reason;
      }
    } catch { }

    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle('🔨 Membre banni')
      .setThumbnail(ban.user.displayAvatarURL())
      .addFields(
        { name: '👤 Utilisateur', value: `${ban.user.tag}\n<@${ban.user.id}>`, inline: true },
        { name: '🆔 ID', value: ban.user.id, inline: true },
        { name: '🛡️ Modérateur', value: moderator, inline: true },
        { name: '📋 Raison', value: reason },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setFooter({ text: `Ban enregistré • ${new Date().toLocaleDateString('fr-FR')}` })
      .setTimestamp();

    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  BAN RETIRÉ
  // ══════════════════════════════════════════════
  client.on(Events.GuildBanRemove, async (ban) => {
    const log = await getLogChannel(client, ban.guild.id);
    if (!log) return;

    let moderator = 'Inconnu';
    try {
      const auditLogs = await ban.guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanRemove, limit: 1 });
      const entry = auditLogs.entries.first();
      if (entry && entry.target?.id === ban.user.id) {
        moderator = entry.executor ? `${entry.executor.tag} (<@${entry.executor.id}>)` : 'Inconnu';
      }
    } catch { }

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('🔓 Membre débanni')
      .setThumbnail(ban.user.displayAvatarURL())
      .addFields(
        { name: '👤 Utilisateur', value: `${ban.user.tag}\n<@${ban.user.id}>`, inline: true },
        { name: '🆔 ID', value: ban.user.id, inline: true },
        { name: '🛡️ Modérateur', value: moderator, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
      )
      .setFooter({ text: `Déban enregistré • ${timeAgo(Date.now())}` })
      .setTimestamp();

    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  MISE À JOUR MEMBRE (rôles, pseudo, timeout)
  // ══════════════════════════════════════════════
  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => {
    const log = await getLogChannel(client, newMember.guild.id);
    if (!log) return;

    const addedRoles = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id));
    const removedRoles = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));

    if (addedRoles.size > 0 || removedRoles.size > 0) {
      let moderator = 'Inconnu';
      try {
        const auditLogs = await newMember.guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 1 });
        const entry = auditLogs.entries.first();
        if (entry && entry.target?.id === newMember.id) {
          moderator = entry.executor ? `${entry.executor.tag} (<@${entry.executor.id}>)` : 'Inconnu';
        }
      } catch { }

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🎭 Rôles modifiés')
        .addFields(
          { name: '👤 Utilisateur', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true },
          { name: '🛡️ Par', value: moderator, inline: true },
          { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
        );

      if (addedRoles.size > 0) embed.addFields({ name: '✅ Ajoutés', value: addedRoles.map(r => `<@&${r.id}>`).join(', ') });
      if (removedRoles.size > 0) embed.addFields({ name: '❌ Retirés', value: removedRoles.map(r => `<@&${r.id}>`).join(', ') });

      embed.setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }

    if (oldMember.nickname !== newMember.nickname) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📝 Pseudo modifié')
        .addFields(
          { name: '👤 Utilisateur', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
          { name: '❌ Avant', value: oldMember.nickname || '*Aucun*', inline: true },
          { name: '✅ Après', value: newMember.nickname || '*Aucun*', inline: true },
        )
        .setFooter({ text: timeAgo(Date.now()) })
        .setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }

    const wasTimedOut = oldMember.communicationDisabledUntil;
    const isTimedOut = newMember.communicationDisabledUntil;

    if (!wasTimedOut && isTimedOut) {
      let moderator = 'Inconnu';
      let reason = 'Aucune raison';
      try {
        const auditLogs = await newMember.guild.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 1 });
        const entry = auditLogs.entries.first();
        if (entry && entry.target?.id === newMember.id) {
          moderator = entry.executor ? `${entry.executor.tag} (<@${entry.executor.id}>)` : 'Inconnu';
          reason = (entry.reason as string) || reason;
        }
      } catch { }

      const embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle('🔇 Timeout appliqué')
        .addFields(
          { name: '👤 Utilisateur', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true },
          { name: '🛡️ Modérateur', value: moderator, inline: true },
          { name: '⏳ Fin du timeout', value: `<t:${Math.floor(isTimedOut.getTime() / 1000)}:R>`, inline: true },
          { name: '📋 Raison', value: reason },
          { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
        )
        .setFooter({ text: timeAgo(Date.now()) })
        .setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }

    if (wasTimedOut && !isTimedOut) {
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setTitle('🔊 Timeout levé')
        .addFields(
          { name: '👤 Utilisateur', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
        )
        .setFooter({ text: timeAgo(Date.now()) })
        .setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }

    if (oldMember.premiumSince === null && newMember.premiumSince !== null) {
      const embed = new EmbedBuilder()
        .setColor(0xff73fa)
        .setTitle('💎 Nouveau Booster!')
        .setThumbnail(newMember.user.displayAvatarURL())
        .addFields(
          { name: '👤 Utilisateur', value: `${newMember.user.tag}\n<@${newMember.id}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true },
        )
        .setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }
  });

  // ══════════════════════════════════════════════
  //  SALONS VOCAUX
  // ══════════════════════════════════════════════
  client.on(Events.VoiceStateUpdate, async (oldState: VoiceState, newState: VoiceState) => {
    const guildId = newState.guild.id || oldState.guild.id;
    const log = await getLogChannel(client, guildId);
    if (!log) return;

    const member = newState.member || oldState.member;
    if (!member || member.user.bot) return;

    const now = Math.floor(Date.now() / 1000);
    let embed: EmbedBuilder | null = null;

    if (!oldState.channelId && newState.channelId) {
      embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setTitle('🎙️ Salon vocal rejoint')
        .addFields(
          { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
          { name: '🔊 Salon', value: `<#${newState.channelId}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${now}:T> *(${timeAgo(Date.now())})*`, inline: true },
        );
    } else if (oldState.channelId && !newState.channelId) {
      embed = new EmbedBuilder()
        .setColor(0xff4444)
        .setTitle('🔇 Salon vocal quitté')
        .addFields(
          { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
          { name: '🔊 Salon quitté', value: `<#${oldState.channelId}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${now}:T> *(${timeAgo(Date.now())})*`, inline: true },
        );
    } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
      embed = new EmbedBuilder()
        .setColor(0xffaa00)
        .setTitle('🔀 Changement de salon vocal')
        .addFields(
          { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
          { name: '❌ Salon quitté', value: `<#${oldState.channelId}>`, inline: true },
          { name: '✅ Salon rejoint', value: `<#${newState.channelId}>`, inline: true },
          { name: '⏱️ Heure', value: `<t:${now}:T>`, inline: true },
        );
    } else if (oldState.channelId === newState.channelId) {
      const changes: string[] = [];
      if (!oldState.selfMute && newState.selfMute) changes.push('🔇 S\'est mis en sourdine');
      if (oldState.selfMute && !newState.selfMute) changes.push('🔊 A retiré sa sourdine');
      if (!oldState.selfDeaf && newState.selfDeaf) changes.push('🎧 S\'est mis en sourdine casque');
      if (oldState.selfDeaf && !newState.selfDeaf) changes.push('🎧 A retiré sa sourdine casque');
      if (!oldState.serverMute && newState.serverMute) changes.push('🔇 A été mis en sourdine par un mod');
      if (oldState.serverMute && !newState.serverMute) changes.push('🔊 Sa sourdine a été levée');
      if (!oldState.streaming && newState.streaming) changes.push('📺 A démarré un stream');
      if (oldState.streaming && !newState.streaming) changes.push('📺 A arrêté le stream');
      if (!oldState.selfVideo && newState.selfVideo) changes.push('📷 A allumé la caméra');
      if (oldState.selfVideo && !newState.selfVideo) changes.push('📷 A éteint la caméra');

      if (changes.length > 0) {
        embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle('🎙️ Activité vocale')
          .addFields(
            { name: '👤 Utilisateur', value: `${member.user.tag}\n<@${member.id}>`, inline: true },
            { name: '🔊 Salon', value: `<#${newState.channelId}>`, inline: true },
            { name: '📋 Changements', value: changes.join('\n') },
            { name: '⏱️ Heure', value: `<t:${now}:T> *(${timeAgo(Date.now())})*`, inline: true },
          );
      }
    }

    if (embed) {
      embed.setTimestamp();
      await log.send({ embeds: [embed] }).catch(() => null);
    }
  });

  // ══════════════════════════════════════════════
  //  SALONS CRÉÉS / MODIFIÉS / SUPPRIMÉS
  // ══════════════════════════════════════════════
  client.on(Events.ChannelCreate, async (channel) => {
    if (!('guild' in channel) || !channel.guild) return;
    const log = await getLogChannel(client, channel.guild.id);
    if (!log) return;

    const typeNames: Record<number, string> = {
      [ChannelType.GuildText]: '📝 Texte',
      [ChannelType.GuildVoice]: '🔊 Vocal',
      [ChannelType.GuildCategory]: '📁 Catégorie',
      [ChannelType.GuildAnnouncement]: '📢 Annonces',
      [ChannelType.GuildForum]: '💬 Forum',
      [ChannelType.GuildStageVoice]: '🎭 Stage',
    };

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('📺 Salon créé')
      .addFields(
        { name: '📺 Nom', value: `<#${channel.id}> (\`${channel.name}\`)`, inline: true },
        { name: '🔤 Type', value: typeNames[channel.type] || 'Inconnu', inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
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
      .addFields(
        { name: '📺 Nom', value: `\`${'name' in channel ? channel.name : 'inconnu'}\``, inline: true },
        { name: '🆔 ID', value: channel.id, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
    if (!('guild' in newChannel) || !newChannel.guild) return;
    const log = await getLogChannel(client, newChannel.guild.id);
    if (!log) return;

    const changes: string[] = [];
    if ('name' in oldChannel && 'name' in newChannel && oldChannel.name !== newChannel.name) {
      changes.push(`**Nom:** \`${oldChannel.name}\` → \`${newChannel.name}\``);
    }
    if ('topic' in oldChannel && 'topic' in newChannel && oldChannel.topic !== newChannel.topic) {
      changes.push(`**Sujet:** \`${oldChannel.topic || 'Aucun'}\` → \`${newChannel.topic || 'Aucun'}\``);
    }
    if ('nsfw' in oldChannel && 'nsfw' in newChannel && oldChannel.nsfw !== newChannel.nsfw) {
      changes.push(`**NSFW:** ${oldChannel.nsfw} → ${newChannel.nsfw}`);
    }

    if (changes.length === 0) return;

    const embed = new EmbedBuilder()
      .setColor(0xffaa00)
      .setTitle('✏️ Salon modifié')
      .addFields(
        { name: '📺 Salon', value: `<#${newChannel.id}>`, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
        { name: '📋 Changements', value: changes.join('\n') },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  RÔLES CRÉÉS / MODIFIÉS / SUPPRIMÉS
  // ══════════════════════════════════════════════
  client.on(Events.GuildRoleCreate, async (role: Role) => {
    const log = await getLogChannel(client, role.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(role.color || 0x00cc66)
      .setTitle('🎭 Rôle créé')
      .addFields(
        { name: '🎭 Nom', value: `<@&${role.id}> (\`${role.name}\`)`, inline: true },
        { name: '🎨 Couleur', value: role.hexColor, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
        { name: '🏅 Mentionnable', value: role.mentionable ? '✅ Oui' : '❌ Non', inline: true },
        { name: '📌 Affiché séparément', value: role.hoist ? '✅ Oui' : '❌ Non', inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildRoleDelete, async (role: Role) => {
    const log = await getLogChannel(client, role.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🗑️ Rôle supprimé')
      .addFields(
        { name: '🎭 Nom', value: `\`${role.name}\``, inline: true },
        { name: '🆔 ID', value: role.id, inline: true },
        { name: '🎨 Couleur', value: role.hexColor, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.GuildRoleUpdate, async (oldRole: Role, newRole: Role) => {
    const log = await getLogChannel(client, newRole.guild.id);
    if (!log) return;

    const changes: string[] = [];
    if (oldRole.name !== newRole.name) changes.push(`**Nom:** \`${oldRole.name}\` → \`${newRole.name}\``);
    if (oldRole.color !== newRole.color) changes.push(`**Couleur:** \`${oldRole.hexColor}\` → \`${newRole.hexColor}\``);
    if (oldRole.hoist !== newRole.hoist) changes.push(`**Affiché séparément:** ${oldRole.hoist} → ${newRole.hoist}`);
    if (oldRole.mentionable !== newRole.mentionable) changes.push(`**Mentionnable:** ${oldRole.mentionable} → ${newRole.mentionable}`);

    if (changes.length === 0) return;

    const embed = new EmbedBuilder()
      .setColor(newRole.color || 0x5865f2)
      .setTitle('✏️ Rôle modifié')
      .addFields(
        { name: '🎭 Rôle', value: `<@&${newRole.id}>`, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
        { name: '📋 Changements', value: changes.join('\n') },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  INVITATIONS
  // ══════════════════════════════════════════════
  client.on(Events.InviteCreate, async (invite) => {
    if (!invite.guild) return;
    const log = await getLogChannel(client, invite.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('🔗 Invitation créée')
      .addFields(
        { name: '🔗 Code', value: `\`${invite.code}\``, inline: true },
        { name: '👤 Créateur', value: invite.inviter ? `${invite.inviter.tag}\n<@${invite.inviter.id}>` : 'Inconnu', inline: true },
        { name: '📺 Salon', value: invite.channel ? `<#${invite.channel.id}>` : 'Inconnu', inline: true },
        { name: '⏳ Expire', value: invite.expiresAt ? `<t:${Math.floor(invite.expiresAt.getTime() / 1000)}:R>` : '**Jamais**', inline: true },
        { name: '🔢 Utilisations max', value: invite.maxUses ? `${invite.maxUses}` : '**Illimitées**', inline: true },
        { name: '⏱️ Créée', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.InviteDelete, async (invite) => {
    if (!invite.guild) return;
    const log = await getLogChannel(client, invite.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🔗 Invitation supprimée')
      .addFields(
        { name: '🔗 Code', value: `\`${invite.code}\``, inline: true },
        { name: '📺 Salon', value: invite.channel ? `<#${invite.channel.id}>` : 'Inconnu', inline: true },
        { name: '⏱️ Supprimée', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  MISE À JOUR DU SERVEUR
  // ══════════════════════════════════════════════
  client.on(Events.GuildUpdate, async (oldGuild, newGuild) => {
    const log = await getLogChannel(client, newGuild.id);
    if (!log) return;

    const changes: string[] = [];
    if (oldGuild.name !== newGuild.name) changes.push(`**Nom:** \`${oldGuild.name}\` → \`${newGuild.name}\``);
    if (oldGuild.icon !== newGuild.icon) changes.push(`**Icône** modifiée`);
    if (oldGuild.banner !== newGuild.banner) changes.push(`**Bannière** modifiée`);
    if (oldGuild.verificationLevel !== newGuild.verificationLevel) {
      changes.push(`**Niveau de vérification:** ${oldGuild.verificationLevel} → ${newGuild.verificationLevel}`);
    }
    if (oldGuild.systemChannel?.id !== newGuild.systemChannel?.id) {
      changes.push(`**Salon système:** <#${newGuild.systemChannel?.id || 'aucun'}>`);
    }

    if (changes.length === 0) return;

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('🏠 Serveur modifié')
      .addFields(
        { name: '📋 Changements', value: changes.join('\n') },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  // ══════════════════════════════════════════════
  //  THREADS
  // ══════════════════════════════════════════════
  client.on(Events.ThreadCreate, async (thread) => {
    if (!thread.guild) return;
    const log = await getLogChannel(client, thread.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('🧵 Thread créé')
      .addFields(
        { name: '🧵 Nom', value: `<#${thread.id}> (\`${thread.name}\`)`, inline: true },
        { name: '📺 Salon parent', value: thread.parent ? `<#${thread.parent.id}>` : 'Inconnu', inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });

  client.on(Events.ThreadDelete, async (thread) => {
    if (!thread.guild) return;
    const log = await getLogChannel(client, thread.guild.id);
    if (!log) return;

    const embed = new EmbedBuilder()
      .setColor(0xff4444)
      .setTitle('🗑️ Thread supprimé')
      .addFields(
        { name: '🧵 Nom', value: `\`${thread.name}\``, inline: true },
        { name: '🆔 ID', value: thread.id, inline: true },
        { name: '⏱️ Heure', value: `<t:${Math.floor(Date.now() / 1000)}:T> *(${timeAgo(Date.now())})*`, inline: true },
      )
      .setTimestamp();
    await log.send({ embeds: [embed] }).catch(() => null);
  });
}
