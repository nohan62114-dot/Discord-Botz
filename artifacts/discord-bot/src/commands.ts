import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  TextChannel,
  GuildMember,
  Role,
} from 'discord.js';
import {
  getUser,
  saveUser,
  getLeaderboard,
  getServerConfig,
  saveServerConfig,
  saveGiveaway,
  getGiveaway,
  getAllGiveaways,
  getAnalytics,
  getMemberHistory,
} from './data.js';
import { levelFromXp, xpForLevel, xpToNextLevel, buildProgressBar } from './levels.js';
import { endGiveaway } from './giveaway.js';

export interface Command {
  data: SlashCommandBuilder | Omit<SlashCommandBuilder, 'addSubcommand' | 'addSubcommandGroup'>;
  execute: (interaction: ChatInputCommandInteraction, client: Client) => Promise<void>;
}

function errorEmbed(msg: string) {
  return new EmbedBuilder().setColor(0xff4444).setDescription(`❌ ${msg}`);
}

function successEmbed(msg: string) {
  return new EmbedBuilder().setColor(0x00cc66).setDescription(`✅ ${msg}`);
}

export const commands: Command[] = [
  {
    data: new SlashCommandBuilder()
      .setName('ping')
      .setDescription('Affiche la latence du bot'),
    async execute(interaction, client) {
      const latency = Date.now() - interaction.createdTimestamp;
      const wsLatency = client.ws.ping;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🏓 Pong!')
        .addFields(
          { name: 'Latence Bot', value: `${latency}ms`, inline: true },
          { name: 'Latence WebSocket', value: `${wsLatency}ms`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('rank')
      .setDescription('Affiche ton niveau et ton XP')
      .addUserOption(opt =>
        opt.setName('utilisateur').setDescription('Utilisateur à voir').setRequired(false),
      ),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur') || interaction.user;
      const guildId = interaction.guildId!;
      const user = getUser(guildId, target.id);
      const level = levelFromXp(user.xp);
      const bar = buildProgressBar(user.xp, level);
      const toNext = xpToNextLevel(user.xp, level);
      const lb = getLeaderboard(guildId);
      const rank = lb.findIndex(u => u.userId === target.id) + 1;

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({ name: target.username, iconURL: target.displayAvatarURL() })
        .setTitle(`📊 Statistiques de ${target.username}`)
        .addFields(
          { name: '🎯 Niveau', value: `**${level}**`, inline: true },
          { name: '⭐ XP Total', value: `**${user.xp}**`, inline: true },
          { name: '🏆 Classement', value: rank > 0 ? `**#${rank}**` : 'Non classé', inline: true },
          { name: '📈 Progression', value: bar },
          { name: '📉 XP pour niveau suivant', value: `${toNext} XP` },
        )
        .setFooter({ text: `Niveau ${level} → ${level + 1} nécessite ${xpForLevel(level + 1)} XP` });

      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription('Top 10 des membres les plus actifs'),
    async execute(interaction) {
      const guildId = interaction.guildId!;
      const lb = getLeaderboard(guildId);

      if (lb.length === 0) {
        return void interaction.reply({ embeds: [errorEmbed('Aucun membre dans le classement.')] });
      }

      const medals = ['🥇', '🥈', '🥉'];
      const lines = lb.map((entry, i) => {
        const medal = medals[i] || `**#${i + 1}**`;
        return `${medal} <@${entry.userId}> — Niveau **${entry.level}** | **${entry.xp}** XP`;
      });

      const embed = new EmbedBuilder()
        .setColor(0xffd700)
        .setTitle('🏆 Classement du serveur')
        .setDescription(lines.join('\n'))
        .setFooter({ text: `${interaction.guild!.name} • Top 10` });

      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setlogchannel')
      .setDescription('Définit le salon des logs')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt =>
        opt.setName('salon').setDescription('Salon de logs').setRequired(true),
      ),
    async execute(interaction) {
      const channel = interaction.options.getChannel('salon')!;
      const config = getServerConfig(interaction.guildId!);
      config.logChannelId = channel.id;
      saveServerConfig(interaction.guildId!, config);
      await interaction.reply({ embeds: [successEmbed(`Salon de logs défini sur <#${channel.id}>`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setlevelupchannel')
      .setDescription('Définit le salon des notifications de niveau')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt =>
        opt.setName('salon').setDescription('Salon level up').setRequired(true),
      ),
    async execute(interaction) {
      const channel = interaction.options.getChannel('salon')!;
      const config = getServerConfig(interaction.guildId!);
      config.levelUpChannelId = channel.id;
      saveServerConfig(interaction.guildId!, config);
      await interaction.reply({ embeds: [successEmbed(`Salon level up défini sur <#${channel.id}>`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setlevelrole')
      .setDescription('Associe un rôle à un niveau')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addIntegerOption(opt =>
        opt.setName('niveau').setDescription('Niveau requis').setRequired(true).setMinValue(1),
      )
      .addRoleOption(opt =>
        opt.setName('role').setDescription('Rôle à attribuer').setRequired(true),
      ),
    async execute(interaction) {
      const level = interaction.options.getInteger('niveau')!;
      const role = interaction.options.getRole('role')!;
      const config = getServerConfig(interaction.guildId!);
      config.levelRoles = config.levelRoles.filter(lr => lr.level !== level);
      config.levelRoles.push({ level, roleId: role.id });
      config.levelRoles.sort((a, b) => a.level - b.level);
      saveServerConfig(interaction.guildId!, config);
      await interaction.reply({
        embeds: [successEmbed(`Rôle <@&${role.id}> attribué au niveau **${level}**`)],
      });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('levelroles')
      .setDescription('Affiche les rôles associés aux niveaux'),
    async execute(interaction) {
      const config = getServerConfig(interaction.guildId!);
      if (config.levelRoles.length === 0) {
        return void interaction.reply({ embeds: [errorEmbed('Aucun rôle de niveau configuré. Utilise `/setlevelrole`')] });
      }
      const lines = config.levelRoles.map(lr => `Niveau **${lr.level}** → <@&${lr.roleId}>`);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🎭 Rôles par niveau')
        .setDescription(lines.join('\n'));
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('say')
      .setDescription('Fait envoyer un message par le bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(opt =>
        opt.setName('message').setDescription('Message à envoyer').setRequired(true),
      )
      .addChannelOption(opt =>
        opt.setName('salon').setDescription('Salon cible (défaut: actuel)').setRequired(false),
      ),
    async execute(interaction) {
      const message = interaction.options.getString('message')!;
      const channel = (interaction.options.getChannel('salon') as TextChannel | null) || (interaction.channel as TextChannel);
      await channel.send(message);
      await interaction.reply({ embeds: [successEmbed(`Message envoyé dans <#${channel.id}>`)], ephemeral: true });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('sayembed')
      .setDescription('Fait envoyer un embed par le bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(opt => opt.setName('titre').setDescription('Titre').setRequired(true))
      .addStringOption(opt => opt.setName('description').setDescription('Description').setRequired(true))
      .addStringOption(opt => opt.setName('couleur').setDescription('Couleur hex ex: #5865f2').setRequired(false))
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon cible').setRequired(false)),
    async execute(interaction) {
      const titre = interaction.options.getString('titre')!;
      const description = interaction.options.getString('description')!;
      const couleur = interaction.options.getString('couleur') || '#5865f2';
      const channel = (interaction.options.getChannel('salon') as TextChannel | null) || (interaction.channel as TextChannel);
      const colorNum = parseInt(couleur.replace('#', ''), 16);
      const embed = new EmbedBuilder()
        .setColor(isNaN(colorNum) ? 0x5865f2 : colorNum)
        .setTitle(titre)
        .setDescription(description);
      await channel.send({ embeds: [embed] });
      await interaction.reply({ embeds: [successEmbed(`Embed envoyé dans <#${channel.id}>`)], ephemeral: true });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('announce')
      .setDescription('Envoie une annonce avec @everyone ou un rôle')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption(opt => opt.setName('message').setDescription('Contenu').setRequired(true))
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
      .addRoleOption(opt => opt.setName('mention').setDescription('Rôle à mentionner (laisser vide pour @everyone)').setRequired(false)),
    async execute(interaction) {
      const message = interaction.options.getString('message')!;
      const channel = interaction.options.getChannel('salon') as TextChannel;
      const role = interaction.options.getRole('mention') as Role | null;
      const mention = role ? `<@&${role.id}>` : '@everyone';
      await channel.send(`${mention}\n\n${message}`);
      await interaction.reply({ embeds: [successEmbed(`Annonce envoyée dans <#${channel.id}>`)], ephemeral: true });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('Gestion des giveaways')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(sub =>
        sub
          .setName('start')
          .setDescription('Démarrer un giveaway')
          .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
          .addStringOption(opt => opt.setName('prix').setDescription('Prix du giveaway').setRequired(true))
          .addStringOption(opt =>
            opt
              .setName('duree')
              .setDescription('Durée (ex: 1h, 30m, 1d)')
              .setRequired(true),
          )
          .addIntegerOption(opt =>
            opt.setName('gagnants').setDescription('Nombre de gagnants').setRequired(true).setMinValue(1).setMaxValue(10),
          ),
      )
      .addSubcommand(sub =>
        sub
          .setName('end')
          .setDescription('Terminer un giveaway immédiatement')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub
          .setName('reroll')
          .setDescription('Relancer le tirage d\'un giveaway')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('list').setDescription('Liste des giveaways actifs'),
      ),
    async execute(interaction, client) {
      const sub = interaction.options.getSubcommand();

      if (sub === 'start') {
        const channel = interaction.options.getChannel('salon') as TextChannel;
        const prize = interaction.options.getString('prix')!;
        const durationStr = interaction.options.getString('duree')!;
        const winners = interaction.options.getInteger('gagnants')!;

        const durationMs = parseDuration(durationStr);
        if (!durationMs) {
          return void interaction.reply({ embeds: [errorEmbed('Durée invalide. Ex: `1h`, `30m`, `2d`')], ephemeral: true });
        }

        const endsAt = Date.now() + durationMs;
        const embed = new EmbedBuilder()
          .setColor(0xff6b6b)
          .setTitle('🎉 GIVEAWAY 🎉')
          .setDescription(`**Prix:** ${prize}\n\nRéagis avec 🎉 pour participer!\n\n**Gagnants:** ${winners}\n**Fin:** <t:${Math.floor(endsAt / 1000)}:R>`)
          .setFooter({ text: `Organisé par ${interaction.user.username}` })
          .setTimestamp(endsAt);

        await interaction.deferReply({ ephemeral: true });
        const msg = await channel.send({ embeds: [embed] });
        await msg.react('🎉');

        saveGiveaway({
          messageId: msg.id,
          channelId: channel.id,
          guildId: interaction.guildId!,
          prize,
          winnersCount: winners,
          endsAt,
          ended: false,
          entries: [],
          winners: [],
          hostId: interaction.user.id,
        });

        await interaction.editReply({ embeds: [successEmbed(`Giveaway démarré dans <#${channel.id}>!\nID: \`${msg.id}\``)] });
      }

      else if (sub === 'end') {
        const messageId = interaction.options.getString('message_id')!;
        const giveaway = getGiveaway(messageId);
        if (!giveaway) return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable.')], ephemeral: true });
        if (giveaway.ended) return void interaction.reply({ embeds: [errorEmbed('Ce giveaway est déjà terminé.')], ephemeral: true });

        await interaction.deferReply({ ephemeral: true });
        await endGiveaway(client, messageId);
        await interaction.editReply({ embeds: [successEmbed('Giveaway terminé!')] });
      }

      else if (sub === 'reroll') {
        const messageId = interaction.options.getString('message_id')!;
        const giveaway = getGiveaway(messageId);
        if (!giveaway || !giveaway.ended) {
          return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable ou pas encore terminé.')], ephemeral: true });
        }

        const entries = giveaway.entries.filter(id => id !== giveaway.hostId);
        if (entries.length === 0) {
          return void interaction.reply({ embeds: [errorEmbed('Aucune entrée pour relancer.')], ephemeral: true });
        }

        const shuffled = entries.sort(() => Math.random() - 0.5);
        const newWinners = shuffled.slice(0, Math.min(giveaway.winnersCount, shuffled.length));
        const channel = client.channels.cache.get(giveaway.channelId) as TextChannel;
        const mentions = newWinners.map(id => `<@${id}>`).join(', ');
        await channel.send({
          embeds: [new EmbedBuilder()
            .setColor(0xff6b6b)
            .setTitle('🎉 Reroll du Giveaway!')
            .setDescription(`Nouveau(x) gagnant(s) pour **${giveaway.prize}**: ${mentions}`)],
        });
        await interaction.reply({ embeds: [successEmbed(`Reroll effectué! Gagnant(s): ${mentions}`)], ephemeral: true });
      }

      else if (sub === 'list') {
        const giveaways = Object.values(getAllGiveaways()).filter(g => !g.ended && g.guildId === interaction.guildId);
        if (giveaways.length === 0) {
          return void interaction.reply({ embeds: [errorEmbed('Aucun giveaway actif.')], ephemeral: true });
        }
        const lines = giveaways.map(g =>
          `🎉 **${g.prize}** — Fin: <t:${Math.floor(g.endsAt / 1000)}:R> — [ID: \`${g.messageId}\`] — ${g.winnersCount} gagnant(s)`,
        );
        const embed = new EmbedBuilder().setColor(0xff6b6b).setTitle('🎉 Giveaways actifs').setDescription(lines.join('\n'));
        await interaction.reply({ embeds: [embed] });
      }
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Expulse un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(false)),
    async execute(interaction) {
      const target = interaction.options.getMember('utilisateur') as GuildMember;
      const reason = interaction.options.getString('raison') || 'Aucune raison';
      if (!target.kickable) {
        return void interaction.reply({ embeds: [errorEmbed('Je ne peux pas expulser ce membre.')], ephemeral: true });
      }
      await target.kick(reason);
      const embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle('👢 Membre expulsé')
        .addFields(
          { name: 'Utilisateur', value: `${target.user.tag}`, inline: true },
          { name: 'Modérateur', value: interaction.user.tag, inline: true },
          { name: 'Raison', value: reason },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Bannit un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(false))
      .addIntegerOption(opt => opt.setName('jours').setDescription('Jours de messages à supprimer (0-7)').setMinValue(0).setMaxValue(7).setRequired(false)),
    async execute(interaction) {
      const target = interaction.options.getMember('utilisateur') as GuildMember;
      const reason = interaction.options.getString('raison') || 'Aucune raison';
      const days = interaction.options.getInteger('jours') ?? 0;
      if (!target.bannable) {
        return void interaction.reply({ embeds: [errorEmbed('Je ne peux pas bannir ce membre.')], ephemeral: true });
      }
      await target.ban({ reason, deleteMessageSeconds: days * 86400 });
      const embed = new EmbedBuilder()
        .setColor(0xff0000)
        .setTitle('🔨 Membre banni')
        .addFields(
          { name: 'Utilisateur', value: `${target.user.tag}`, inline: true },
          { name: 'Modérateur', value: interaction.user.tag, inline: true },
          { name: 'Raison', value: reason },
          { name: 'Messages supprimés', value: `${days} jours`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Met un membre en sourdine temporairement')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addStringOption(opt => opt.setName('duree').setDescription('Durée (ex: 10m, 1h, 1d)').setRequired(true))
      .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(false)),
    async execute(interaction) {
      const target = interaction.options.getMember('utilisateur') as GuildMember;
      const durationStr = interaction.options.getString('duree')!;
      const reason = interaction.options.getString('raison') || 'Aucune raison';
      const durationMs = parseDuration(durationStr);
      if (!durationMs) {
        return void interaction.reply({ embeds: [errorEmbed('Durée invalide.')], ephemeral: true });
      }
      await target.timeout(durationMs, reason);
      const embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle('🔇 Timeout')
        .addFields(
          { name: 'Utilisateur', value: `${target.user.tag}`, inline: true },
          { name: 'Durée', value: durationStr, inline: true },
          { name: 'Modérateur', value: interaction.user.tag, inline: true },
          { name: 'Raison', value: reason },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Avertit un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(true)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const reason = interaction.options.getString('raison')!;
      const userData = getUser(interaction.guildId!, target.id);
      userData.warnings.push({
        reason,
        date: new Date().toISOString(),
        moderator: interaction.user.tag,
      });
      saveUser(interaction.guildId!, target.id, userData);
      const embed = new EmbedBuilder()
        .setColor(0xffcc00)
        .setTitle('⚠️ Avertissement')
        .addFields(
          { name: 'Utilisateur', value: `${target.tag}`, inline: true },
          { name: 'Modérateur', value: interaction.user.tag, inline: true },
          { name: 'Raison', value: reason },
          { name: 'Total avertissements', value: `${userData.warnings.length}`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('warnings')
      .setDescription('Affiche les avertissements d\'un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const userData = getUser(interaction.guildId!, target.id);
      if (userData.warnings.length === 0) {
        return void interaction.reply({ embeds: [successEmbed(`**${target.tag}** n'a aucun avertissement.`)] });
      }
      const lines = userData.warnings.map(
        (w, i) => `**${i + 1}.** ${w.reason}\n   *Par: ${w.moderator} — ${new Date(w.date).toLocaleDateString('fr-FR')}*`,
      );
      const embed = new EmbedBuilder()
        .setColor(0xffcc00)
        .setTitle(`⚠️ Avertissements de ${target.tag}`)
        .setDescription(lines.join('\n\n'));
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('clearwarnings')
      .setDescription('Supprime tous les avertissements d\'un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const userData = getUser(interaction.guildId!, target.id);
      userData.warnings = [];
      saveUser(interaction.guildId!, target.id, userData);
      await interaction.reply({ embeds: [successEmbed(`Avertissements de **${target.tag}** effacés.`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('clear')
      .setDescription('Supprime des messages en masse')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption(opt =>
        opt.setName('nombre').setDescription('Nombre de messages (1-100)').setRequired(true).setMinValue(1).setMaxValue(100),
      ),
    async execute(interaction) {
      const amount = interaction.options.getInteger('nombre')!;
      const channel = interaction.channel as TextChannel;
      await interaction.deferReply({ ephemeral: true });
      const deleted = await channel.bulkDelete(amount, true);
      await interaction.editReply({ embeds: [successEmbed(`${deleted.size} message(s) supprimé(s).`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('userinfo')
      .setDescription('Affiche les informations d\'un utilisateur')
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(false)),
    async execute(interaction) {
      const member = (interaction.options.getMember('utilisateur') || interaction.member) as GuildMember;
      const user = member.user;
      const userData = getUser(interaction.guildId!, user.id);
      const level = levelFromXp(userData.xp);
      const roles = member.roles.cache.filter(r => r.id !== interaction.guildId).map(r => `<@&${r.id}>`).join(', ') || 'Aucun';

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() })
        .setThumbnail(user.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: '🆔 ID', value: user.id, inline: true },
          { name: '📅 Compte créé', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
          { name: '📥 A rejoint le serveur', value: member.joinedAt ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:D>` : 'Inconnu', inline: true },
          { name: '🎯 Niveau', value: `${level}`, inline: true },
          { name: '⭐ XP', value: `${userData.xp}`, inline: true },
          { name: '⚠️ Avertissements', value: `${userData.warnings.length}`, inline: true },
          { name: '🎭 Rôles', value: roles.length > 1024 ? roles.slice(0, 1021) + '...' : roles },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('serverinfo')
      .setDescription('Affiche les informations du serveur'),
    async execute(interaction) {
      const guild = interaction.guild!;
      await guild.fetch();
      const members = guild.memberCount;
      const channels = guild.channels.cache.size;
      const roles = guild.roles.cache.size;
      const boosts = guild.premiumSubscriptionCount ?? 0;

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({ name: guild.name, iconURL: guild.iconURL() || undefined })
        .setThumbnail(guild.iconURL({ size: 256 }) || null)
        .addFields(
          { name: '🆔 ID', value: guild.id, inline: true },
          { name: '👑 Propriétaire', value: `<@${guild.ownerId}>`, inline: true },
          { name: '📅 Créé le', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
          { name: '👥 Membres', value: `${members}`, inline: true },
          { name: '📺 Salons', value: `${channels}`, inline: true },
          { name: '🎭 Rôles', value: `${roles}`, inline: true },
          { name: '💎 Boosts', value: `${boosts} (Niveau ${guild.premiumTier})`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('help')
      .setDescription('Affiche toutes les commandes disponibles'),
    async execute(interaction) {
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📚 Liste des commandes')
        .setDescription('Voici toutes les commandes disponibles:')
        .addFields(
          {
            name: '📊 Niveaux',
            value: '`/rank` — Voir ton niveau\n`/leaderboard` — Top 10\n`/levelroles` — Rôles par niveau',
          },
          {
            name: '🎉 Giveaway',
            value: '`/giveaway start` — Créer\n`/giveaway end` — Terminer\n`/giveaway reroll` — Relancer\n`/giveaway list` — Lister',
          },
          {
            name: '🔨 Modération',
            value: '`/kick` — Expulser\n`/ban` — Bannir\n`/timeout` — Sourdine temporaire\n`/warn` — Avertir\n`/warnings` — Voir avertissements\n`/clearwarnings` — Effacer avertissements\n`/clear` — Supprimer messages',
          },
          {
            name: '📢 Messages',
            value: '`/say` — Faire parler le bot\n`/sayembed` — Envoyer un embed\n`/announce` — Annonce avec mention',
          },
          {
            name: '⚙️ Configuration (Admin)',
            value: '`/setlogchannel` — Salon de logs\n`/setlevelupchannel` — Salon level up\n`/setlevelrole` — Rôle de niveau',
          },
          {
            name: '🔍 Informations',
            value: '`/ping` — Latence bot\n`/userinfo` — Info utilisateur\n`/serverinfo` — Info serveur\n`/help` — Cette aide',
          },
          {
            name: '📈 Analytiques',
            value: '`/analytics` — Stats de croissance du serveur\n`/memberhistory` — Historique rejoins/quitter d\'un membre',
          },
        )
        .setFooter({ text: 'Bot Discord complet • Niveaux, logs avancés, giveaways, analytics et plus!' });
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('analytics')
      .setDescription('Affiche les analytiques de croissance du serveur'),
    async execute(interaction) {
      const guildId = interaction.guildId!;
      const stats = getAnalytics(guildId);
      const guild = interaction.guild!;

      function bar(n: number, max: number, size = 12): string {
        const filled = max > 0 ? Math.round((n / max) * size) : 0;
        return '█'.repeat(filled) + '░'.repeat(size - filled);
      }

      const maxStat = Math.max(stats.joins7, stats.leaves7, 1);

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`📈 Analytiques de ${guild.name}`)
        .setThumbnail(guild.iconURL({ size: 256 }) || null)
        .addFields(
          {
            name: '📊 Aujourd\'hui',
            value: `📥 **${stats.joinsToday}** rejoints · 📤 **${stats.leavesToday}** partis\nNet: **${stats.joinsToday > stats.leavesToday ? '+' : ''}${stats.joinsToday - stats.leavesToday}**`,
            inline: false,
          },
          {
            name: '📅 7 derniers jours',
            value: [
              `📥 Rejoints: **${stats.joins7}** ${bar(stats.joins7, maxStat)}`,
              `📤 Partis:   **${stats.leaves7}** ${bar(stats.leaves7, maxStat)}`,
              `📊 Net: **${stats.joins7 > stats.leaves7 ? '+' : ''}${stats.joins7 - stats.leaves7}**`,
              stats.growth7 ? `📈 Croissance: **${Number(stats.growth7) >= 0 ? '+' : ''}${stats.growth7}%**` : '',
            ].filter(Boolean).join('\n'),
            inline: true,
          },
          {
            name: '📅 30 derniers jours',
            value: [
              `📥 Rejoints: **${stats.joins30}**`,
              `📤 Partis:   **${stats.leaves30}**`,
              `📊 Net: **${stats.joins30 > stats.leaves30 ? '+' : ''}${stats.joins30 - stats.leaves30}**`,
            ].join('\n'),
            inline: true,
          },
          {
            name: '🏆 Record',
            value: stats.peakMemberCount > 0
              ? `**${stats.peakMemberCount}** membres\n<t:${Math.floor(stats.peakTimestamp / 1000)}:D>`
              : 'Pas encore de données',
            inline: true,
          },
          {
            name: '📈 Total historique',
            value: `📥 **${stats.totalJoins}** rejoints au total\n📤 **${stats.totalLeaves}** partis au total`,
            inline: true,
          },
          {
            name: '👥 Membres actuels',
            value: `**${guild.memberCount}** membres`,
            inline: true,
          },
        );

      if (stats.rejoiners.length > 0) {
        embed.addFields({
          name: '🔄 Membres revenus',
          value: stats.rejoiners.map(id => `<@${id}>`).join(', '),
        });
      }

      embed.setFooter({ text: `Données collectées depuis que le bot est sur le serveur` }).setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('memberhistory')
      .setDescription('Historique des rejoins et départs d\'un membre')
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const guildId = interaction.guildId!;
      const history = getMemberHistory(guildId, target.id);

      if (history.length === 0) {
        const embed = new EmbedBuilder()
          .setColor(0xffaa00)
          .setDescription(`Aucun historique pour **${target.tag}**. Le bot n\'a pas enregistré cet utilisateur.`);
        return void interaction.reply({ embeds: [embed] });
      }

      const joinCount = history.filter(e => e.type === 'join').length;
      const leaveCount = history.filter(e => e.type === 'leave').length;
      const lastEvent = history.at(-1)!;
      const isCurrentlyHere = lastEvent.type === 'join';

      const lines = history.slice(-10).reverse().map(e => {
        const icon = e.type === 'join' ? '📥' : '📤';
        const label = e.type === 'join' ? 'Rejoint' : 'Parti';
        return `${icon} **${label}** — <t:${Math.floor(e.timestamp / 1000)}:D> à <t:${Math.floor(e.timestamp / 1000)}:T> *(${e.memberCount} membres)*`;
      });

      const embed = new EmbedBuilder()
        .setColor(isCurrentlyHere ? 0x00cc66 : 0xff4444)
        .setAuthor({ name: target.tag, iconURL: target.displayAvatarURL() })
        .setTitle(`📋 Historique de ${target.username}`)
        .addFields(
          { name: '📍 Statut actuel', value: isCurrentlyHere ? '✅ Sur le serveur' : '❌ Absent', inline: true },
          { name: '📥 Total rejoints', value: `**${joinCount}**`, inline: true },
          { name: '📤 Total partis', value: `**${leaveCount}**`, inline: true },
          { name: `📋 Historique (${Math.min(history.length, 10)} derniers événements)`, value: lines.join('\n') || 'Aucun' },
        )
        .setFooter({ text: `${history.length} événement(s) au total` })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
    },
  },
];

function parseDuration(str: string): number | null {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return value * (multipliers[unit] || 0);
}
