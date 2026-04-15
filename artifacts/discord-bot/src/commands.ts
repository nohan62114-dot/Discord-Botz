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
  getSnipe,
  addSuggestion,
  getSuggestions,
  getTicketConfig,
  saveTicketConfig,
  getTicket,
  saveTicket,
  getAllTickets,
  getAutoDeleteConfig,
  saveAutoDeleteConfig,
  removeAutoDeleteConfig,
  getAIConfig,
  saveAIConfig,
  getAllRecurringMessages,
  saveRecurringMessage,
  deleteRecurringMessage,
  getRecurringMessage,
  generateRecurringId,
} from './data.js';
import { AI_MODES, AIMode, clearAIHistory, clearAllAIHistoryForUser } from './ai.js';
import { buildGiveawayEmbed, endGiveaway } from './giveaway.js';
import { levelFromXp, xpForLevel, xpToNextLevel, buildProgressBar } from './levels.js';
import {
  buildTicketPanel,
  createTicket,
  DEFAULT_CATEGORIES,
  PRIORITY_LABELS,
  PRIORITY_COLORS,
  generateTranscript,
} from './tickets.js';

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
      .setDescription('Affiche les latences précises du bot'),
    async execute(interaction, client) {
      const start = Date.now();
      await interaction.deferReply();
      const apiLatency = Date.now() - start;
      const wsLatency = client.ws.ping;
      const interactionLatency = Date.now() - interaction.createdTimestamp;

      function pingBar(ms: number): string {
        const level = ms < 80 ? 10 : ms < 150 ? 7 : ms < 250 ? 4 : 2;
        return `\`${'█'.repeat(level)}${'░'.repeat(10 - level)}\``;
      }
      function pingLabel(ms: number): string {
        return ms < 80 ? '🟢 Excellent' : ms < 150 ? '🟡 Bon' : ms < 250 ? '🟠 Élevé' : '🔴 Critique';
      }
      function pingColor(ms: number): number {
        return ms < 80 ? 0x00cc66 : ms < 150 ? 0xffd700 : ms < 250 ? 0xff8800 : 0xed4245;
      }

      const worstPing = Math.max(wsLatency, apiLatency);

      const embed = new EmbedBuilder()
        .setColor(pingColor(worstPing))
        .setTitle('🏓 Latences — Nono Bot')
        .addFields(
          {
            name: '🌐 WebSocket (Heartbeat)',
            value: `**${wsLatency}ms** ${pingBar(wsLatency)}\n${pingLabel(wsLatency)}`,
            inline: true,
          },
          {
            name: '⚡ API Discord',
            value: `**${apiLatency}ms** ${pingBar(apiLatency)}\n${pingLabel(apiLatency)}`,
            inline: true,
          },
          {
            name: '💬 Interaction Round-trip',
            value: `**${interactionLatency}ms** ${pingBar(interactionLatency)}\n${pingLabel(interactionLatency)}`,
            inline: true,
          },
          {
            name: '📊 Résumé global',
            value: `Ping moyen: **${Math.round((wsLatency + apiLatency) / 2)}ms** • ${pingLabel(Math.round((wsLatency + apiLatency) / 2))}`,
            inline: false,
          },
        )
        .setFooter({ text: `Mesuré le ${new Date().toLocaleString('fr-FR')}` })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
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
      .setDescription('Gestion complète des giveaways')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(sub =>
        sub.setName('start')
          .setDescription('Démarrer un giveaway')
          .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true))
          .addStringOption(opt => opt.setName('prix').setDescription('Prix du giveaway').setRequired(true))
          .addStringOption(opt => opt.setName('duree').setDescription('Durée (ex: 1h, 30m, 1d, 2h30m)').setRequired(true))
          .addIntegerOption(opt => opt.setName('gagnants').setDescription('Nombre de gagnants').setRequired(true).setMinValue(1).setMaxValue(20))
          .addStringOption(opt => opt.setName('description').setDescription('Description facultative du giveaway').setRequired(false))
          .addRoleOption(opt => opt.setName('role_requis').setDescription('Rôle requis pour participer').setRequired(false))
          .addRoleOption(opt => opt.setName('bonus_role').setDescription('Rôle qui donne des entrées bonus').setRequired(false))
          .addIntegerOption(opt => opt.setName('bonus_entrees').setDescription('Nombre d\'entrées bonus (défaut: 2)').setRequired(false).setMinValue(1).setMaxValue(10)),
      )
      .addSubcommand(sub =>
        sub.setName('end')
          .setDescription('Terminer un giveaway immédiatement')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('reroll')
          .setDescription('Relancer le tirage d\'un giveaway terminé')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true))
          .addIntegerOption(opt => opt.setName('gagnants').setDescription('Nombre de gagnants à retirer (défaut: même qu\'avant)').setRequired(false).setMinValue(1).setMaxValue(20)),
      )
      .addSubcommand(sub =>
        sub.setName('list').setDescription('Liste des giveaways actifs et terminés'),
      )
      .addSubcommand(sub =>
        sub.setName('info')
          .setDescription('Détails complets d\'un giveaway')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('cancel')
          .setDescription('Annuler un giveaway sans tirer de gagnant')
          .addStringOption(opt => opt.setName('message_id').setDescription('ID du message giveaway').setRequired(true)),
      ),
    async execute(interaction, client) {
      const sub = interaction.options.getSubcommand();

      if (sub === 'start') {
        const channel = interaction.options.getChannel('salon') as TextChannel;
        const prize = interaction.options.getString('prix')!;
        const durationStr = interaction.options.getString('duree')!;
        const winnersCount = interaction.options.getInteger('gagnants')!;
        const description = interaction.options.getString('description') ?? undefined;
        const requiredRole = interaction.options.getRole('role_requis');
        const bonusRole = interaction.options.getRole('bonus_role');
        const bonusEntries = interaction.options.getInteger('bonus_entrees') ?? 2;

        const durationMs = parseDuration(durationStr);
        if (!durationMs) {
          return void interaction.reply({ embeds: [errorEmbed('Durée invalide. Ex: `1h`, `30m`, `2d`')], ephemeral: true });
        }

        const endsAt = Date.now() + durationMs;
        const giveawayData = {
          messageId: '',
          channelId: channel.id,
          guildId: interaction.guildId!,
          prize,
          winnersCount,
          endsAt,
          ended: false,
          entries: [],
          winners: [],
          hostId: interaction.user.id,
          description,
          requiredRoleId: requiredRole?.id,
          bonusRoles: bonusRole ? [{ roleId: bonusRole.id, extraEntries: bonusEntries }] : [],
        };

        await interaction.deferReply({ ephemeral: true });
        const embed = buildGiveawayEmbed(giveawayData, interaction.guild);
        const msg = await channel.send({ embeds: [embed] });
        await msg.react('🎉');

        giveawayData.messageId = msg.id;
        saveGiveaway(giveawayData);

        const confirmLines = [
          `🎉 Giveaway démarré dans <#${channel.id}>!`,
          `🏆 Prix: **${prize}**`,
          `👥 Gagnants: **${winnersCount}**`,
          `⏱️ Fin: <t:${Math.floor(endsAt / 1000)}:R>`,
          requiredRole ? `🔒 Rôle requis: <@&${requiredRole.id}>` : '',
          bonusRole ? `⭐ Bonus: <@&${bonusRole.id}> → +${bonusEntries} entrées` : '',
          `\n📌 ID du message: \`${msg.id}\``,
        ].filter(Boolean).join('\n');

        await interaction.editReply({ embeds: [successEmbed(confirmLines)] });
      }

      else if (sub === 'end') {
        const messageId = interaction.options.getString('message_id')!;
        const giveaway = getGiveaway(messageId);
        if (!giveaway) return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable.')], ephemeral: true });
        if (giveaway.ended) return void interaction.reply({ embeds: [errorEmbed('Ce giveaway est déjà terminé.')], ephemeral: true });

        await interaction.deferReply({ ephemeral: true });
        await endGiveaway(client, messageId);
        await interaction.editReply({ embeds: [successEmbed(`Giveaway terminé!\n🏆 Prix: **${giveaway.prize}**`)] });
      }

      else if (sub === 'reroll') {
        const messageId = interaction.options.getString('message_id')!;
        const overrideWinners = interaction.options.getInteger('gagnants');
        const giveaway = getGiveaway(messageId);
        if (!giveaway || !giveaway.ended) {
          return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable ou pas encore terminé.')], ephemeral: true });
        }

        const entries = giveaway.entries.filter(id => id !== giveaway.hostId);
        if (entries.length === 0) {
          return void interaction.reply({ embeds: [errorEmbed('Aucune entrée pour relancer.')], ephemeral: true });
        }

        const count = overrideWinners ?? giveaway.winnersCount;
        const shuffled = [...entries].sort(() => Math.random() - 0.5);
        const newWinners = shuffled.slice(0, Math.min(count, shuffled.length));
        const channel = client.channels.cache.get(giveaway.channelId) as TextChannel;
        const mentions = newWinners.map(id => `<@${id}>`).join(', ');

        await channel.send({
          content: `🎉 ${mentions}`,
          embeds: [new EmbedBuilder()
            .setColor(0xffd700)
            .setTitle('🔄 Reroll du Giveaway!')
            .setDescription(`**${giveaway.prize}**\n\nNouveau(x) gagnant(s): ${mentions}`)
            .setFooter({ text: `Reroll demandé par ${interaction.user.tag}` })
            .setTimestamp()],
        });
        await interaction.reply({ embeds: [successEmbed(`Reroll effectué!\n🏆 Gagnant(s): ${mentions}`)], ephemeral: true });
      }

      else if (sub === 'list') {
        const all = Object.values(getAllGiveaways()).filter(g => g.guildId === interaction.guildId);
        const active = all.filter(g => !g.ended);
        const ended = all.filter(g => g.ended).slice(-5);

        const embed = new EmbedBuilder().setColor(0xff6b6b).setTitle('🎉 Giveaways').setTimestamp();

        if (active.length > 0) {
          embed.addFields({
            name: `🟢 Actifs (${active.length})`,
            value: active.map(g => [
              `🎁 **${g.prize}** — ${g.winnersCount} gagnant(s)`,
              `⏱️ Fin: <t:${Math.floor(g.endsAt / 1000)}:R> • 👥 ${g.entries.length} participant(s)`,
              g.requiredRoleId ? `🔒 <@&${g.requiredRoleId}>` : '',
              `\`${g.messageId}\``,
            ].filter(Boolean).join('\n')).join('\n\n'),
          });
        } else {
          embed.addFields({ name: '🟢 Actifs', value: '_Aucun giveaway actif_' });
        }

        if (ended.length > 0) {
          embed.addFields({
            name: `🔴 Terminés (derniers ${ended.length})`,
            value: ended.reverse().map(g =>
              `🎁 **${g.prize}** — 🏆 ${g.winners.length > 0 ? g.winners.map(id => `<@${id}>`).join(', ') : '_Aucun gagnant_'}`,
            ).join('\n'),
          });
        }

        await interaction.reply({ embeds: [embed] });
      }

      else if (sub === 'info') {
        const messageId = interaction.options.getString('message_id')!;
        const giveaway = getGiveaway(messageId);
        if (!giveaway) return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable.')], ephemeral: true });

        const embed = new EmbedBuilder()
          .setColor(giveaway.ended ? 0x888888 : 0xff6b6b)
          .setTitle(`🎉 Info Giveaway — ${giveaway.prize}`)
          .addFields(
            { name: '🎁 Prix', value: giveaway.prize, inline: true },
            { name: '🏆 Gagnants', value: `${giveaway.winnersCount}`, inline: true },
            { name: '🔌 Statut', value: giveaway.ended ? '🔴 Terminé' : '🟢 En cours', inline: true },
            { name: '👤 Organisateur', value: `<@${giveaway.hostId}>`, inline: true },
            { name: '👥 Participants', value: `${giveaway.entries.length}`, inline: true },
            { name: '⏱️ Fin', value: `<t:${Math.floor(giveaway.endsAt / 1000)}:F>`, inline: true },
          );

        if (giveaway.description) embed.addFields({ name: '📝 Description', value: giveaway.description });
        if (giveaway.requiredRoleId) embed.addFields({ name: '🔒 Rôle requis', value: `<@&${giveaway.requiredRoleId}>`, inline: true });
        if (giveaway.bonusRoles && giveaway.bonusRoles.length > 0) {
          embed.addFields({ name: '⭐ Bonus rôles', value: giveaway.bonusRoles.map(b => `<@&${b.roleId}> → +${b.extraEntries} entrées`).join('\n'), inline: true });
        }

        if (giveaway.ended && giveaway.winners.length > 0) {
          embed.addFields({ name: '🏆 Gagnant(s)', value: giveaway.winners.map(id => `<@${id}>`).join(', ') });
        }

        embed.addFields({ name: '🔗 Message ID', value: `\`${giveaway.messageId}\``, inline: true });
        embed.setTimestamp();

        await interaction.reply({ embeds: [embed] });
      }

      else if (sub === 'cancel') {
        const messageId = interaction.options.getString('message_id')!;
        const giveaway = getGiveaway(messageId);
        if (!giveaway) return void interaction.reply({ embeds: [errorEmbed('Giveaway introuvable.')], ephemeral: true });
        if (giveaway.ended) return void interaction.reply({ embeds: [errorEmbed('Ce giveaway est déjà terminé.')], ephemeral: true });

        giveaway.ended = true;
        saveGiveaway(giveaway);

        const channel = client.channels.cache.get(giveaway.channelId) as TextChannel | undefined;
        if (channel) {
          try {
            const msg = await channel.messages.fetch(messageId);
            await msg.edit({
              embeds: [new EmbedBuilder()
                .setColor(0xed4245)
                .setTitle('❌ GIVEAWAY ANNULÉ')
                .setDescription(`**${giveaway.prize}**\n\nCe giveaway a été annulé par <@${interaction.user.id}>.`)
                .setTimestamp()],
            });
          } catch { /* ignore */ }
        }

        await interaction.reply({ embeds: [successEmbed(`Giveaway **${giveaway.prize}** annulé.`)] });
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
      .setDescription('Analytiques précises de croissance, santé et activité du serveur'),
    async execute(interaction, client) {
      const guildId = interaction.guildId!;
      const guild = interaction.guild!;
      const stats = getAnalytics(guildId);

      function bar(n: number, max: number, size = 10): string {
        const filled = max > 0 ? Math.min(Math.round((n / max) * size), size) : 0;
        return `\`[${'█'.repeat(filled)}${'░'.repeat(size - filled)}]\``;
      }

      function pct(a: number, b: number): string {
        if (b === 0) return 'N/A';
        const p = ((a - b) / b * 100);
        const sign = p >= 0 ? '+' : '';
        return `${sign}${p.toFixed(1)}%`;
      }

      function trend(n: number): string {
        return n > 0 ? '📈' : n < 0 ? '📉' : '➡️';
      }

      const now = guild.memberCount;
      const bots = guild.members.cache.filter(m => m.user.bot).size;
      const humans = now - bots;
      const botPct = now > 0 ? ((bots / now) * 100).toFixed(1) : '0.0';
      const retentionRate = stats.totalJoins > 0
        ? ((now / stats.totalJoins) * 100).toFixed(1)
        : 'N/A';

      const wsLatency = client.ws.ping;
      const apiStart = Date.now();
      await interaction.deferReply();
      const apiLatency = Date.now() - apiStart;

      const net7 = stats.joins7 - stats.leaves7;
      const net30 = stats.joins30 - stats.leaves30;
      const netToday = stats.joinsToday - stats.leavesToday;
      const max7 = Math.max(stats.joins7, stats.leaves7, 1);
      const max30 = Math.max(stats.joins30, stats.leaves30, 1);

      const healthScore = Math.min(100, Math.max(0, Math.round(
        50
        + (net7 > 0 ? 20 : net7 < 0 ? -20 : 0)
        + (net30 > 0 ? 15 : net30 < 0 ? -15 : 0)
        + (parseFloat(retentionRate) > 80 ? 15 : parseFloat(retentionRate) > 50 ? 7 : -5),
      )));

      const healthBar = `${'🟩'.repeat(Math.floor(healthScore / 10))}${'⬜'.repeat(10 - Math.floor(healthScore / 10))}`;
      const healthLabel = healthScore >= 80 ? '🟢 Excellent' : healthScore >= 60 ? '🟡 Bon' : healthScore >= 40 ? '🟠 Moyen' : '🔴 Mauvais';

      const pingColor = wsLatency < 100 ? 0x00cc66 : wsLatency < 200 ? 0xffaa00 : 0xed4245;
      const pingLabel = wsLatency < 100 ? '🟢 Excellent' : wsLatency < 200 ? '🟡 Moyen' : '🔴 Élevé';

      const embed = new EmbedBuilder()
        .setColor(healthScore >= 60 ? 0x00cc66 : healthScore >= 40 ? 0xffaa00 : 0xed4245)
        .setAuthor({ name: guild.name, iconURL: guild.iconURL() ?? undefined })
        .setTitle('📊 Tableau de Bord — Analytiques')
        .setThumbnail(guild.iconURL({ size: 256 }) ?? null)
        .addFields(
          {
            name: '👥 Membres actuels',
            value: [
              `**${now.toLocaleString('fr-FR')}** membres au total`,
              `👤 Humains: **${humans.toLocaleString('fr-FR')}** (${(100 - parseFloat(botPct)).toFixed(1)}%)`,
              `🤖 Bots: **${bots}** (${botPct}%)`,
              `📌 Taux de rétention: **${retentionRate}%**`,
            ].join('\n'),
            inline: false,
          },
          {
            name: '🏥 Santé du serveur',
            value: `${healthBar} **${healthScore}/100** — ${healthLabel}`,
            inline: false,
          },
          {
            name: '📊 Aujourd\'hui',
            value: [
              `📥 +**${stats.joinsToday}** | 📤 -**${stats.leavesToday}**`,
              `${trend(netToday)} Net: **${netToday >= 0 ? '+' : ''}${netToday}** membres`,
            ].join('\n'),
            inline: true,
          },
          {
            name: '📅 7 derniers jours',
            value: [
              `📥 +**${stats.joins7}** ${bar(stats.joins7, max7)}`,
              `📤 -**${stats.leaves7}** ${bar(stats.leaves7, max7)}`,
              `${trend(net7)} Net: **${net7 >= 0 ? '+' : ''}${net7}** | ${pct(now, now - net7)}`,
            ].join('\n'),
            inline: true,
          },
          {
            name: '📅 30 derniers jours',
            value: [
              `📥 +**${stats.joins30}** ${bar(stats.joins30, max30)}`,
              `📤 -**${stats.leaves30}** ${bar(stats.leaves30, max30)}`,
              `${trend(net30)} Net: **${net30 >= 0 ? '+' : ''}${net30}** | ${pct(now, now - net30)}`,
            ].join('\n'),
            inline: true,
          },
          {
            name: '📈 Historique total',
            value: [
              `📥 **${stats.totalJoins.toLocaleString('fr-FR')}** rejoints (total)`,
              `📤 **${stats.totalLeaves.toLocaleString('fr-FR')}** partis (total)`,
              `📊 Net global: **${stats.totalJoins - stats.totalLeaves >= 0 ? '+' : ''}${(stats.totalJoins - stats.totalLeaves).toLocaleString('fr-FR')}**`,
            ].join('\n'),
            inline: true,
          },
          {
            name: '🏆 Pic de membres',
            value: stats.peakMemberCount > 0
              ? `**${stats.peakMemberCount.toLocaleString('fr-FR')}** membres\n📅 <t:${Math.floor(stats.peakTimestamp / 1000)}:D>\n${now < stats.peakMemberCount ? `📉 -${stats.peakMemberCount - now} vs pic` : '🟢 Pic actuel!'}`
              : '_Aucune donnée_',
            inline: true,
          },
          {
            name: '🏓 Latences',
            value: [
              `🌐 WebSocket: **${wsLatency}ms** — ${pingLabel}`,
              `⚡ API: **${apiLatency}ms**`,
              `\`WS: ${'█'.repeat(Math.min(10, Math.round(wsLatency / 30)))}${'░'.repeat(Math.max(0, 10 - Math.min(10, Math.round(wsLatency / 30))))}\``,
            ].join('\n'),
            inline: true,
          },
        );

      if (stats.rejoiners.length > 0) {
        embed.addFields({
          name: `🔄 Revenus sur le serveur (${stats.rejoiners.length})`,
          value: stats.rejoiners.map(id => `<@${id}>`).join(' '),
          inline: false,
        });
      }

      embed
        .setFooter({ text: `📊 Analytiques en temps réel • ${guild.name}` })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    },
  },

  // ══════ XP ADMIN ══════
  {
    data: new SlashCommandBuilder()
      .setName('addxp')
      .setDescription('Ajoute de l\'XP à un membre (Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addIntegerOption(opt => opt.setName('xp').setDescription('Quantité d\'XP').setRequired(true).setMinValue(1).setMaxValue(100000)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const amount = interaction.options.getInteger('xp')!;
      const guildId = interaction.guildId!;
      const userData = getUser(guildId, target.id);
      const oldLevel = levelFromXp(userData.xp);
      userData.xp += amount;
      const newLevel = levelFromXp(userData.xp);
      userData.level = newLevel;
      saveUser(guildId, target.id, userData);
      const levelUp = newLevel > oldLevel ? `\n🎉 Level up! Niveau **${newLevel}**!` : '';
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setTitle('⭐ XP Ajouté')
        .addFields(
          { name: '👤 Utilisateur', value: `${target.tag}`, inline: true },
          { name: '⭐ XP Ajouté', value: `+**${amount}**`, inline: true },
          { name: '📊 XP Total', value: `**${userData.xp}**`, inline: true },
          { name: '🎯 Niveau', value: `**${newLevel}**${levelUp}`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('removexp')
      .setDescription('Retire de l\'XP à un membre (Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addIntegerOption(opt => opt.setName('xp').setDescription('Quantité d\'XP').setRequired(true).setMinValue(1).setMaxValue(100000)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const amount = interaction.options.getInteger('xp')!;
      const guildId = interaction.guildId!;
      const userData = getUser(guildId, target.id);
      userData.xp = Math.max(0, userData.xp - amount);
      userData.level = levelFromXp(userData.xp);
      saveUser(guildId, target.id, userData);
      const embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setTitle('⭐ XP Retiré')
        .addFields(
          { name: '👤 Utilisateur', value: `${target.tag}`, inline: true },
          { name: '⭐ XP Retiré', value: `-**${amount}**`, inline: true },
          { name: '📊 XP Total', value: `**${userData.xp}**`, inline: true },
          { name: '🎯 Niveau', value: `**${userData.level}**`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setxp')
      .setDescription('Définit exactement l\'XP d\'un membre (Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true))
      .addIntegerOption(opt => opt.setName('xp').setDescription('XP à définir').setRequired(true).setMinValue(0)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const amount = interaction.options.getInteger('xp')!;
      const guildId = interaction.guildId!;
      const userData = getUser(guildId, target.id);
      userData.xp = amount;
      userData.level = levelFromXp(amount);
      saveUser(guildId, target.id, userData);
      await interaction.reply({ embeds: [successEmbed(`XP de **${target.tag}** défini à **${amount}** (Niveau **${userData.level}**)`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('resetlevel')
      .setDescription('Remet à zéro l\'XP et le niveau d\'un membre (Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Membre').setRequired(true)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur')!;
      const guildId = interaction.guildId!;
      const userData = getUser(guildId, target.id);
      userData.xp = 0;
      userData.level = 0;
      saveUser(guildId, target.id, userData);
      await interaction.reply({ embeds: [successEmbed(`XP et niveau de **${target.tag}** remis à zéro.`)] });
    },
  },

  // ══════ BOT INFO ══════
  {
    data: new SlashCommandBuilder()
      .setName('botinfo')
      .setDescription('Informations et statistiques du bot'),
    async execute(interaction, client) {
      const guildCount = client.guilds.cache.size;
      const memberCount = client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0);
      const ping = client.ws.ping;
      const uptimeMs = process.uptime() * 1000;
      const s = Math.floor(uptimeMs / 1000);
      const m = Math.floor(s / 60);
      const h = Math.floor(m / 60);
      const d = Math.floor(h / 24);
      const uptime = d > 0 ? `${d}j ${h % 24}h ${m % 60}min` : h > 0 ? `${h}h ${m % 60}min` : `${m}min ${s % 60}s`;

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({ name: client.user!.tag, iconURL: client.user!.displayAvatarURL() })
        .setTitle('🤖 Informations du Bot')
        .setThumbnail(client.user!.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: '🌐 Serveurs', value: `**${guildCount}**`, inline: true },
          { name: '👥 Membres totaux', value: `**${memberCount.toLocaleString()}**`, inline: true },
          { name: '🏓 Ping WebSocket', value: `**${ping}ms**`, inline: true },
          { name: '⏱️ Uptime', value: `**${uptime}**`, inline: true },
          { name: '📊 Commandes', value: `**${client.application?.commands.cache.size ?? '23'}**`, inline: true },
          { name: '🔧 Technologie', value: `**discord.js v14**`, inline: true },
          { name: '📅 Bot créé', value: `<t:${Math.floor(client.user!.createdTimestamp / 1000)}:D>`, inline: true },
          { name: '🆔 ID', value: client.user!.id, inline: true },
        )
        .setFooter({ text: 'Utilise /help pour voir toutes les commandes' })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ POLL ══════
  {
    data: new SlashCommandBuilder()
      .setName('poll')
      .setDescription('Crée un sondage')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(opt => opt.setName('question').setDescription('Question du sondage').setRequired(true))
      .addStringOption(opt => opt.setName('option1').setDescription('Option 1').setRequired(false))
      .addStringOption(opt => opt.setName('option2').setDescription('Option 2').setRequired(false))
      .addStringOption(opt => opt.setName('option3').setDescription('Option 3').setRequired(false))
      .addStringOption(opt => opt.setName('option4').setDescription('Option 4').setRequired(false))
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon cible').setRequired(false)),
    async execute(interaction) {
      const question = interaction.options.getString('question')!;
      const options = [
        interaction.options.getString('option1'),
        interaction.options.getString('option2'),
        interaction.options.getString('option3'),
        interaction.options.getString('option4'),
      ].filter(Boolean) as string[];
      const channel = (interaction.options.getChannel('salon') as TextChannel | null) || (interaction.channel as TextChannel);

      const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📊 Sondage')
        .setDescription(`**${question}**`)
        .setFooter({ text: `Sondage créé par ${interaction.user.tag}` })
        .setTimestamp();

      if (options.length >= 2) {
        embed.addFields({ name: 'Options', value: options.map((o, i) => `${emojis[i]} ${o}`).join('\n') });
      }

      const msg = await channel.send({ embeds: [embed] });

      if (options.length >= 2) {
        for (let i = 0; i < options.length; i++) {
          await msg.react(emojis[i]);
        }
      } else {
        await msg.react('👍');
        await msg.react('👎');
        await msg.react('🤷');
      }

      await interaction.reply({ embeds: [successEmbed(`Sondage créé dans <#${channel.id}>!`)], ephemeral: true });
    },
  },

  // ══════ SUGGESTIONS ══════
  {
    data: new SlashCommandBuilder()
      .setName('suggest')
      .setDescription('Soumettre une suggestion pour le serveur')
      .addStringOption(opt => opt.setName('suggestion').setDescription('Ta suggestion').setRequired(true)),
    async execute(interaction) {
      const content = interaction.options.getString('suggestion')!;
      const guildId = interaction.guildId!;
      const config = getServerConfig(guildId);

      const n = addSuggestion(guildId, interaction.user.id, content);

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`💡 Suggestion #${n}`)
        .setDescription(content)
        .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
        .addFields({ name: '📊 Statut', value: '⏳ En attente' })
        .setTimestamp();

      if (config.suggestionChannelId) {
        const suggChannel = interaction.guild!.channels.cache.get(config.suggestionChannelId) as TextChannel | undefined;
        if (suggChannel) {
          const msg = await suggChannel.send({ embeds: [embed] });
          await msg.react('✅');
          await msg.react('❌');
          await interaction.reply({ embeds: [successEmbed(`Suggestion #${n} envoyée dans <#${config.suggestionChannelId}>!`)], ephemeral: true });
          return;
        }
      }

      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setsuggestionchannel')
      .setDescription('Définit le salon des suggestions')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon').setRequired(true)),
    async execute(interaction) {
      const channel = interaction.options.getChannel('salon')!;
      const config = getServerConfig(interaction.guildId!);
      config.suggestionChannelId = channel.id;
      saveServerConfig(interaction.guildId!, config);
      await interaction.reply({ embeds: [successEmbed(`Salon de suggestions défini sur <#${channel.id}>`)] });
    },
  },

  // ══════ AUTO-RÔLE & BIENVENUE ══════
  {
    data: new SlashCommandBuilder()
      .setName('autorole')
      .setDescription('Définit le rôle automatique donné aux nouveaux membres')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addRoleOption(opt => opt.setName('role').setDescription('Rôle à donner (vide pour désactiver)').setRequired(false)),
    async execute(interaction) {
      const role = interaction.options.getRole('role') as Role | null;
      const config = getServerConfig(interaction.guildId!);
      if (role) {
        config.autoRoleId = role.id;
        saveServerConfig(interaction.guildId!, config);
        await interaction.reply({ embeds: [successEmbed(`Auto-rôle défini sur <@&${role.id}>. Chaque nouveau membre le recevra automatiquement.`)] });
      } else {
        config.autoRoleId = undefined;
        saveServerConfig(interaction.guildId!, config);
        await interaction.reply({ embeds: [successEmbed('Auto-rôle désactivé.')] });
      }
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('setwelcome')
      .setDescription('Configure le message de bienvenue')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon de bienvenue').setRequired(true))
      .addStringOption(opt => opt.setName('message').setDescription('Message ({user} {username} {server} {count})').setRequired(false)),
    async execute(interaction) {
      const channel = interaction.options.getChannel('salon')!;
      const message = interaction.options.getString('message') || 'Bienvenue sur **{server}** {user}! Tu es le membre n°**{count}**! 🎉';
      const config = getServerConfig(interaction.guildId!);
      config.welcomeChannelId = channel.id;
      config.welcomeMessage = message;
      saveServerConfig(interaction.guildId!, config);
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setTitle('✅ Bienvenue configurée')
        .addFields(
          { name: '📺 Salon', value: `<#${channel.id}>` },
          { name: '💬 Message', value: message },
          { name: '📝 Variables', value: '`{user}` mention • `{username}` nom • `{server}` serveur • `{count}` nb membres' },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ SNIPE ══════
  {
    data: new SlashCommandBuilder()
      .setName('snipe')
      .setDescription('Affiche le dernier message supprimé dans ce salon'),
    async execute(interaction) {
      const snipe = getSnipe(interaction.channelId);
      if (!snipe) {
        return void interaction.reply({ embeds: [errorEmbed('Aucun message supprimé récemment dans ce salon.')], ephemeral: true });
      }
      const timeSince = Math.floor((Date.now() - snipe.timestamp) / 1000);
      const embed = new EmbedBuilder()
        .setColor(0xff4444)
        .setTitle('🔍 Dernier message supprimé')
        .setDescription(snipe.content)
        .setAuthor({ name: snipe.authorTag, iconURL: snipe.authorAvatar })
        .addFields(
          { name: '⏱️ Envoyé', value: `<t:${Math.floor(snipe.timestamp / 1000)}:T>`, inline: true },
          { name: '🕐 Il y a', value: `${timeSince}s`, inline: true },
        )
        .setFooter({ text: `ID auteur: ${snipe.authorId}` })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ AVATAR ══════
  {
    data: new SlashCommandBuilder()
      .setName('avatar')
      .setDescription('Affiche l\'avatar d\'un utilisateur')
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Utilisateur').setRequired(false)),
    async execute(interaction) {
      const target = interaction.options.getUser('utilisateur') || interaction.user;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`🖼️ Avatar de ${target.username}`)
        .setImage(target.displayAvatarURL({ size: 1024 }))
        .addFields(
          { name: '🔗 PNG', value: `[Télécharger](${target.displayAvatarURL({ size: 1024, extension: 'png' })})`, inline: true },
          { name: '🔗 WebP', value: `[Télécharger](${target.displayAvatarURL({ size: 1024, extension: 'webp' })})`, inline: true },
        );
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ LOCK / UNLOCK ══════
  {
    data: new SlashCommandBuilder()
      .setName('lock')
      .setDescription('Verrouille le salon (empêche les membres d\'envoyer des messages)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption(opt => opt.setName('raison').setDescription('Raison').setRequired(false)),
    async execute(interaction) {
      const channel = interaction.channel as TextChannel;
      const reason = interaction.options.getString('raison') || 'Aucune raison';
      await channel.permissionOverwrites.edit(interaction.guild!.roles.everyone, { SendMessages: false });
      const embed = new EmbedBuilder()
        .setColor(0xff4444)
        .setTitle('🔒 Salon verrouillé')
        .addFields(
          { name: '📺 Salon', value: `<#${channel.id}>`, inline: true },
          { name: '🛡️ Par', value: `${interaction.user.tag}`, inline: true },
          { name: '📋 Raison', value: reason },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('unlock')
      .setDescription('Déverrouille le salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      const channel = interaction.channel as TextChannel;
      await channel.permissionOverwrites.edit(interaction.guild!.roles.everyone, { SendMessages: null });
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setTitle('🔓 Salon déverrouillé')
        .addFields(
          { name: '📺 Salon', value: `<#${channel.id}>`, inline: true },
          { name: '🛡️ Par', value: `${interaction.user.tag}`, inline: true },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ SLOWMODE ══════
  {
    data: new SlashCommandBuilder()
      .setName('slowmode')
      .setDescription('Définit le mode lent du salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addIntegerOption(opt => opt.setName('secondes').setDescription('Délai en secondes (0 = désactiver, max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600)),
    async execute(interaction) {
      const seconds = interaction.options.getInteger('secondes')!;
      const channel = interaction.channel as TextChannel;
      await channel.setRateLimitPerUser(seconds);
      const msg = seconds === 0 ? 'Mode lent désactivé.' : `Mode lent défini à **${seconds} seconde${seconds > 1 ? 's' : ''}**.`;
      await interaction.reply({ embeds: [successEmbed(msg)] });
    },
  },

  // ══════ ACTIVITÉ ══════
  {
    data: new SlashCommandBuilder()
      .setName('activity')
      .setDescription('Statistiques d\'activité du serveur (top membres par messages)'),
    async execute(interaction) {
      const guildId = interaction.guildId!;
      const lb = getLeaderboard(guildId);
      const allUsers = lb.map(u => ({ ...u, data: getUser(guildId, u.userId) }));
      const byMessages = [...allUsers].sort((a, b) => (b.data.messageCount ?? 0) - (a.data.messageCount ?? 0)).slice(0, 10);

      if (byMessages.length === 0) {
        return void interaction.reply({ embeds: [errorEmbed('Aucune donnée d\'activité disponible.')] });
      }

      const medals = ['🥇', '🥈', '🥉'];
      const msgLines = byMessages.map((u, i) => {
        const medal = medals[i] || `**#${i + 1}**`;
        return `${medal} <@${u.userId}> — **${(u.data.messageCount ?? 0).toLocaleString()}** messages | Niv.**${u.level}**`;
      });

      const xpLines = lb.map((u, i) => {
        const medal = medals[i] || `**#${i + 1}**`;
        return `${medal} <@${u.userId}> — **${u.xp.toLocaleString()}** XP`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📊 Activité du serveur')
        .addFields(
          { name: '💬 Top messages', value: msgLines.join('\n') || 'Aucun' },
          { name: '⭐ Top XP', value: xpLines.slice(0, 5).join('\n') || 'Aucun' },
        )
        .setFooter({ text: `${interaction.guild!.name} • Stats depuis l'installation du bot` })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  // ══════ ROLL & 8BALL ══════
  {
    data: new SlashCommandBuilder()
      .setName('roll')
      .setDescription('Lance un dé')
      .addIntegerOption(opt => opt.setName('faces').setDescription('Nombre de faces (défaut: 6)').setRequired(false).setMinValue(2).setMaxValue(1000000)),
    async execute(interaction) {
      const sides = interaction.options.getInteger('faces') || 6;
      const result = Math.floor(Math.random() * sides) + 1;
      const embed = new EmbedBuilder()
        .setColor(0xffd700)
        .setTitle('🎲 Lancer de dé')
        .setDescription(`D**${sides}** → **${result}**`)
        .setFooter({ text: result === sides ? '🎉 Maximum!' : result === 1 ? '💀 Minimum...' : '' });
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('8ball')
      .setDescription('Pose une question à la boule magique 🎱')
      .addStringOption(opt => opt.setName('question').setDescription('Ta question').setRequired(true)),
    async execute(interaction) {
      const question = interaction.options.getString('question')!;
      const responses = [
        ['✅ Oui, absolument!', 0x00cc66], ['✅ C\'est certain.', 0x00cc66], ['✅ Tout à fait!', 0x00cc66],
        ['✅ Très probablement.', 0x00cc66], ['✅ Les signes pointent vers oui.', 0x00cc66],
        ['🤷 Je ne sais pas...', 0xffaa00], ['🤷 Demande plus tard.', 0xffaa00], ['🤷 Difficile à dire.', 0xffaa00],
        ['❌ Non, pas du tout.', 0xff4444], ['❌ Mes sources disent non.', 0xff4444],
        ['❌ Ne compte pas là-dessus.', 0xff4444], ['❌ Les perspectives ne sont pas bonnes.', 0xff4444],
      ] as const;
      const [response, color] = responses[Math.floor(Math.random() * responses.length)];
      const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle('🎱 Boule Magique')
        .addFields(
          { name: '❓ Question', value: question },
          { name: '🔮 Réponse', value: response },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('coin')
      .setDescription('Lance une pièce (pile ou face)'),
    async execute(interaction) {
      const result = Math.random() < 0.5 ? '🪙 Pile' : '🟡 Face';
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(0xffd700).setTitle('🪙 Lancer de pièce').setDescription(`**${result}**`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('choose')
      .setDescription('Choisit au hasard parmi des options')
      .addStringOption(opt => opt.setName('options').setDescription('Options séparées par des virgules (ex: option1, option2, option3)').setRequired(true)),
    async execute(interaction) {
      const raw = interaction.options.getString('options')!;
      const choices = raw.split(',').map(s => s.trim()).filter(Boolean);
      if (choices.length < 2) {
        return void interaction.reply({ embeds: [errorEmbed('Donne au moins 2 options séparées par des virgules.')], ephemeral: true });
      }
      const chosen = choices[Math.floor(Math.random() * choices.length)];
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('🎯 Mon choix')
        .addFields(
          { name: '🗂️ Options', value: choices.map((c, i) => `${i + 1}. ${c}`).join('\n'), inline: true },
          { name: '✅ Choix', value: `**${chosen}**`, inline: true },
        );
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

  // ══════════════════════════════════════════════
  //  SYSTÈME DE TICKETS
  // ══════════════════════════════════════════════

  {
    data: new SlashCommandBuilder()
      .setName('ticketsetup')
      .setDescription('Envoie le panneau de tickets dans ce salon (ou un salon cible)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt => opt.setName('salon').setDescription('Salon cible (défaut: salon actuel)').setRequired(false)),
    async execute(interaction, client) {
      const channel = (interaction.options.getChannel('salon') as TextChannel | null) ?? (interaction.channel as TextChannel);
      const config = getTicketConfig(interaction.guildId!);
      const panel = buildTicketPanel(config, interaction.guild!);
      const msg = await channel.send(panel);
      config.panelChannelId = channel.id;
      config.panelMessageId = msg.id;
      saveTicketConfig(interaction.guildId!, config);
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(0x00cc66).setDescription(`✅ Panneau de tickets envoyé dans <#${channel.id}>!`)], ephemeral: true });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketconfig')
      .setDescription('Configure le système de tickets')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addSubcommand(sub =>
        sub.setName('supportrole')
          .setDescription('Rôle staff qui voit tous les tickets')
          .addRoleOption(o => o.setName('role').setDescription('Rôle').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('logchannel')
          .setDescription('Salon pour les transcripts et logs de tickets')
          .addChannelOption(o => o.setName('salon').setDescription('Salon').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('maxtickets')
          .setDescription('Nb max de tickets ouverts par utilisateur')
          .addIntegerOption(o => o.setName('max').setDescription('Maximum (1-5)').setRequired(true).setMinValue(1).setMaxValue(5)),
      )
      .addSubcommand(sub =>
        sub.setName('categories')
          .setDescription('Activer/désactiver des catégories (IDs séparés par virgules)')
          .addStringOption(o => o.setName('ids').setDescription('support, report, appeal, partnership, other').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('status')
          .setDescription('Voir la config actuelle'),
      ),
    async execute(interaction) {
      const sub = interaction.options.getSubcommand();
      const guildId = interaction.guildId!;
      const config = getTicketConfig(guildId);

      if (sub === 'supportrole') {
        const role = interaction.options.getRole('role')!;
        config.supportRoleId = role.id;
        saveTicketConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Rôle staff: <@&${role.id}>`)] });
      }

      if (sub === 'logchannel') {
        const chan = interaction.options.getChannel('salon')!;
        config.logChannelId = chan.id;
        saveTicketConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Logs de tickets: <#${chan.id}>`)] });
      }

      if (sub === 'maxtickets') {
        const max = interaction.options.getInteger('max')!;
        config.maxTicketsPerUser = max;
        saveTicketConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Max tickets par utilisateur: **${max}**`)] });
      }

      if (sub === 'categories') {
        const ids = interaction.options.getString('ids')!.split(',').map(s => s.trim().toLowerCase());
        const valid = DEFAULT_CATEGORIES.map(c => c.id);
        const filtered = ids.filter(id => valid.includes(id));
        config.categories = filtered;
        saveTicketConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Catégories activées: ${filtered.map(id => `\`${id}\``).join(', ')}`)] });
      }

      if (sub === 'status') {
        const embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle('⚙️ Config Tickets')
          .addFields(
            { name: '👷 Rôle staff', value: config.supportRoleId ? `<@&${config.supportRoleId}>` : '—', inline: true },
            { name: '📋 Salon logs', value: config.logChannelId ? `<#${config.logChannelId}>` : '—', inline: true },
            { name: '📊 Max tickets/user', value: `**${config.maxTicketsPerUser ?? 1}**`, inline: true },
            { name: '📂 Catégories', value: config.categories?.length ? config.categories.join(', ') : 'Toutes', inline: true },
            { name: '📌 Panneau', value: config.panelChannelId ? `<#${config.panelChannelId}>` : '—', inline: true },
          );
        return void interaction.reply({ embeds: [embed], ephemeral: true });
      }
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticket')
      .setDescription('Ouvrir un ticket manuellement')
      .addStringOption(opt =>
        opt.setName('categorie')
          .setDescription('Catégorie')
          .setRequired(false)
          .addChoices(
            { name: '🛠️ Support Général', value: 'support' },
            { name: '🐛 Signalement', value: 'report' },
            { name: '⚖️ Appel de sanction', value: 'appeal' },
            { name: '🤝 Partenariat', value: 'partnership' },
            { name: '📋 Autre', value: 'other' },
          ),
      ),
    async execute(interaction, client) {
      await interaction.deferReply({ ephemeral: true });
      const category = interaction.options.getString('categorie') ?? 'support';
      const result = await createTicket(client, interaction.guild!, interaction.user, category);
      if (!result.success) {
        return void interaction.editReply({ content: result.error });
      }
      return void interaction.editReply({ content: `✅ Ton ticket a été créé : <#${result.channel!.id}>` });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketclose')
      .setDescription('Ferme le ticket actuel')
      .addStringOption(opt => opt.setName('raison').setDescription('Raison de la fermeture').setRequired(false)),
    async execute(interaction, client) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const { closeTicket } = await import('./tickets.js');
      const config = getTicketConfig(interaction.guildId!);
      await interaction.deferReply();
      await closeTicket(interaction.channel as TextChannel, ticket, interaction.user, config.logChannelId, client);
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketadd')
      .setDescription('Ajoute un utilisateur au ticket')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Utilisateur à ajouter').setRequired(true)),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const target = interaction.options.getUser('utilisateur')!;
      await (interaction.channel as TextChannel).permissionOverwrites.edit(target.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
      });
      if (!ticket.participants.includes(target.id)) {
        ticket.participants.push(target.id);
        saveTicket(ticket);
      }
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setDescription(`✅ <@${target.id}> a été ajouté au ticket par **${interaction.user.tag}**`);
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketremove')
      .setDescription('Retire un utilisateur du ticket')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addUserOption(opt => opt.setName('utilisateur').setDescription('Utilisateur à retirer').setRequired(true)),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const target = interaction.options.getUser('utilisateur')!;
      if (target.id === ticket.userId) {
        return void interaction.reply({ embeds: [errorEmbed('Tu ne peux pas retirer le créateur du ticket.')], ephemeral: true });
      }
      await (interaction.channel as TextChannel).permissionOverwrites.delete(target.id).catch(() => null);
      ticket.participants = ticket.participants.filter(p => p !== target.id);
      saveTicket(ticket);
      const embed = new EmbedBuilder()
        .setColor(0xff8800)
        .setDescription(`🚫 <@${target.id}> a été retiré du ticket par **${interaction.user.tag}**`);
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketrename')
      .setDescription('Renomme le salon ticket')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption(opt => opt.setName('nom').setDescription('Nouveau nom').setRequired(true)),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const name = interaction.options.getString('nom')!.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 50);
      await (interaction.channel as TextChannel).setName(name);
      await interaction.reply({ embeds: [successEmbed(`Ticket renommé en **${name}**`)] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketclaim')
      .setDescription('Claim ou unclaim ce ticket'),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      if (ticket.claimedBy === interaction.user.id) {
        ticket.claimedBy = undefined;
        ticket.claimedByTag = undefined;
        saveTicket(ticket);
        return void interaction.reply({ embeds: [successEmbed('Tu as unclaim ce ticket.')] });
      }
      ticket.claimedBy = interaction.user.id;
      ticket.claimedByTag = interaction.user.tag;
      saveTicket(ticket);
      const embed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setDescription(`👤 **${interaction.user.tag}** a pris en charge ce ticket!`);
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketpriority')
      .setDescription('Définit la priorité du ticket')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(opt =>
        opt.setName('niveau')
          .setDescription('Niveau de priorité')
          .setRequired(true)
          .addChoices(
            { name: '🟢 Faible', value: 'low' },
            { name: '🟡 Moyen', value: 'medium' },
            { name: '🟠 Élevé', value: 'high' },
            { name: '🔴 Urgent', value: 'urgent' },
          ),
      ),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const level = interaction.options.getString('niveau') as 'low' | 'medium' | 'high' | 'urgent';
      ticket.priority = level;
      saveTicket(ticket);
      await (interaction.channel as TextChannel).edit({ topic: `Ticket #${String(ticket.id).padStart(4, '0')} | ${ticket.userTag} | Priorité: ${level.toUpperCase()}` }).catch(() => null);
      const embed = new EmbedBuilder()
        .setColor(PRIORITY_COLORS[level])
        .setDescription(`⚡ Priorité changée à **${PRIORITY_LABELS[level]}** par **${interaction.user.tag}**`);
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketstats')
      .setDescription('Statistiques du système de tickets')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      const all = getAllTickets(interaction.guildId!);
      const open = all.filter(t => t.status === 'open');
      const closed = all.filter(t => t.status === 'closed');
      const claimed = open.filter(t => t.claimedBy);
      const byCategory = Object.fromEntries(DEFAULT_CATEGORIES.map(c => [c.id, all.filter(t => t.category === c.id).length]));
      const avgClose = closed.length > 0
        ? Math.floor(closed.filter(t => t.closedAt).reduce((acc, t) => acc + (t.closedAt! - t.createdAt), 0) / closed.length / 60000)
        : null;

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📊 Statistiques Tickets')
        .addFields(
          { name: '🎫 Total', value: `**${all.length}**`, inline: true },
          { name: '🟢 Ouverts', value: `**${open.length}**`, inline: true },
          { name: '🔒 Fermés', value: `**${closed.length}**`, inline: true },
          { name: '👷 Claim', value: `**${claimed.length}** / ${open.length}`, inline: true },
          { name: '⏱️ Temps moyen fermeture', value: avgClose !== null ? `**${avgClose}min**` : '—', inline: true },
          { name: '📂 Par catégorie', value: DEFAULT_CATEGORIES.filter(c => byCategory[c.id] > 0).map(c => `${c.emoji} ${c.label.split(' ').slice(1).join(' ')}: **${byCategory[c.id]}**`).join('\n') || '—', inline: false },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('ticketlist')
      .setDescription('Liste tous les tickets ouverts')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      const all = getAllTickets(interaction.guildId!);
      const open = all.filter(t => t.status === 'open').sort((a, b) => b.createdAt - a.createdAt);
      if (open.length === 0) {
        return void interaction.reply({ embeds: [successEmbed('Aucun ticket ouvert en ce moment. 🎉')] });
      }
      const lines = open.slice(0, 20).map(t => {
        const cat = DEFAULT_CATEGORIES.find(c => c.id === t.category);
        const claimText = t.claimedBy ? `👤 <@${t.claimedBy}>` : '👷 _non claim_';
        return `**#${String(t.id).padStart(4, '0')}** <#${t.channelId}> — <@${t.userId}> ${cat?.emoji ?? '📋'} ${claimText}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`🎫 Tickets ouverts (${open.length})`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: `Affiche les 20 premiers sur ${open.length}` })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('tickettranscript')
      .setDescription('Génère manuellement le transcript de ce ticket')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      const ticket = getTicket(interaction.channelId);
      if (!ticket) {
        return void interaction.reply({ embeds: [errorEmbed('Ce salon n\'est pas un ticket.')], ephemeral: true });
      }
      const buf = generateTranscript(ticket);
      const { AttachmentBuilder } = await import('discord.js');
      const attachment = new AttachmentBuilder(buf, { name: `transcript-ticket-${String(ticket.id).padStart(4, '0')}.txt` });
      await interaction.reply({
        embeds: [successEmbed('Transcript généré!')],
        files: [attachment],
      });
    },
  },

  // ══════════════════════════════════════════════
  //  AUTO-MESSAGE RÉCURRENT
  // ══════════════════════════════════════════════

  {
    data: new SlashCommandBuilder()
      .setName('automessage')
      .setDescription('Messages automatiques récurrents (envoie, supprime, répète)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(sub =>
        sub.setName('add')
          .setDescription('Créer un nouveau message récurrent')
          .addChannelOption(o => o.setName('salon').setDescription('Salon de destination').setRequired(true))
          .addStringOption(o => o.setName('nom').setDescription('Nom de ce message (pour l\'identifier)').setRequired(true))
          .addIntegerOption(o => o.setName('intervalle').setDescription('Intervalle en secondes (min 30)').setRequired(true).setMinValue(30).setMaxValue(604800))
          .addStringOption(o => o.setName('contenu').setDescription('Contenu du message (texte ou description d\'embed)').setRequired(true))
          .addBooleanOption(o => o.setName('embed').setDescription('Envoyer sous forme d\'embed? (défaut: oui)').setRequired(false))
          .addStringOption(o => o.setName('titre_embed').setDescription('Titre de l\'embed (si embed = oui)').setRequired(false))
          .addStringOption(o => o.setName('couleur').setDescription('Couleur hex de l\'embed (ex: #ff6b6b)').setRequired(false)),
      )
      .addSubcommand(sub =>
        sub.setName('list')
          .setDescription('Voir tous les messages récurrents du serveur'),
      )
      .addSubcommand(sub =>
        sub.setName('remove')
          .setDescription('Supprimer un message récurrent')
          .addStringOption(o => o.setName('id').setDescription('ID du message récurrent').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('enable')
          .setDescription('Activer un message récurrent')
          .addStringOption(o => o.setName('id').setDescription('ID du message récurrent').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('disable')
          .setDescription('Désactiver un message récurrent (sans le supprimer)')
          .addStringOption(o => o.setName('id').setDescription('ID du message récurrent').setRequired(true)),
      )
      .addSubcommand(sub =>
        sub.setName('preview')
          .setDescription('Prévisualiser un message récurrent maintenant')
          .addStringOption(o => o.setName('id').setDescription('ID du message récurrent').setRequired(true)),
      ),
    async execute(interaction, client) {
      const sub = interaction.options.getSubcommand();
      const guildId = interaction.guildId!;

      function formatInterval(s: number): string {
        if (s < 60) return `${s}s`;
        if (s < 3600) return `${Math.floor(s / 60)}min ${s % 60 > 0 ? (s % 60) + 's' : ''}`.trim();
        if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60) > 0 ? Math.floor((s % 3600) / 60) + 'min' : ''}`.trim();
        return `${Math.floor(s / 86400)}j`;
      }

      if (sub === 'add') {
        const channel = interaction.options.getChannel('salon')!;
        const name = interaction.options.getString('nom')!;
        const interval = interaction.options.getInteger('intervalle')!;
        const content = interaction.options.getString('contenu')!;
        const useEmbed = interaction.options.getBoolean('embed') ?? true;
        const embedTitle = interaction.options.getString('titre_embed') ?? undefined;
        const colorStr = interaction.options.getString('couleur');

        let embedColor = 0x5865f2;
        if (colorStr) {
          const parsed = parseInt(colorStr.replace('#', ''), 16);
          if (!isNaN(parsed)) embedColor = parsed;
        }

        const all = getAllRecurringMessages(guildId);
        if (all.length >= 10) {
          return void interaction.reply({ embeds: [errorEmbed('Limite atteinte (10 messages récurrents max par serveur).')], ephemeral: true });
        }

        const id = generateRecurringId();
        saveRecurringMessage({
          id,
          guildId,
          channelId: channel.id,
          name,
          content,
          embedTitle,
          embedDescription: useEmbed ? content : undefined,
          embedColor,
          useEmbed,
          intervalSeconds: interval,
          enabled: true,
          lastSentAt: 0,
          lastMessageId: undefined,
        });

        const embed = new EmbedBuilder()
          .setColor(0x00cc66)
          .setTitle('✅ Message Récurrent Créé')
          .addFields(
            { name: '📛 Nom', value: name, inline: true },
            { name: '📺 Salon', value: `<#${channel.id}>`, inline: true },
            { name: '⏱️ Intervalle', value: `**${formatInterval(interval)}** (${interval}s)`, inline: true },
            { name: '🎨 Style', value: useEmbed ? '📊 Embed' : '💬 Texte simple', inline: true },
            { name: '🔌 Statut', value: '🟢 Activé', inline: true },
            { name: '🆔 ID', value: `\`${id}\``, inline: false },
            { name: '💬 Aperçu du contenu', value: content.slice(0, 200), inline: false },
          )
          .setFooter({ text: 'Le premier envoi se fera dans moins d\'une minute' })
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
      }

      else if (sub === 'list') {
        const all = getAllRecurringMessages(guildId);
        if (all.length === 0) {
          return void interaction.reply({
            embeds: [new EmbedBuilder()
              .setColor(0x5865f2)
              .setDescription('📭 Aucun message récurrent configuré.\nUtilise `/automessage add` pour en créer un.')],
          });
        }

        const embed = new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle(`🔁 Messages Récurrents (${all.length}/10)`)
          .setDescription(all.map(m => [
            `**${m.name}** — ${m.enabled ? '🟢' : '🔴'} <#${m.channelId}>`,
            `⏱️ Toutes les **${formatInterval(m.intervalSeconds)}** | ${m.useEmbed ? '📊 Embed' : '💬 Texte'}`,
            `${m.lastSentAt > 0 ? `📤 Dernier envoi: <t:${Math.floor(m.lastSentAt / 1000)}:R>` : '📤 Jamais envoyé'}`,
            `🆔 \`${m.id}\``,
          ].join('\n')).join('\n\n'))
          .setTimestamp();

        await interaction.reply({ embeds: [embed] });
      }

      else if (sub === 'remove') {
        const id = interaction.options.getString('id')!;
        const msg = getRecurringMessage(id);
        if (!msg || msg.guildId !== guildId) {
          return void interaction.reply({ embeds: [errorEmbed('Message récurrent introuvable.')], ephemeral: true });
        }

        if (msg.lastMessageId) {
          const channel = client.channels.cache.get(msg.channelId) as TextChannel | undefined;
          if (channel) {
            try {
              const old = await channel.messages.fetch(msg.lastMessageId);
              await old.delete();
            } catch { /* already deleted */ }
          }
        }

        deleteRecurringMessage(id);
        await interaction.reply({ embeds: [successEmbed(`Message récurrent **${msg.name}** supprimé.`)] });
      }

      else if (sub === 'enable') {
        const id = interaction.options.getString('id')!;
        const msg = getRecurringMessage(id);
        if (!msg || msg.guildId !== guildId) {
          return void interaction.reply({ embeds: [errorEmbed('Message récurrent introuvable.')], ephemeral: true });
        }
        msg.enabled = true;
        msg.lastSentAt = 0;
        saveRecurringMessage(msg);
        await interaction.reply({ embeds: [successEmbed(`**${msg.name}** activé — prochain envoi dans moins de 5 secondes.`)] });
      }

      else if (sub === 'disable') {
        const id = interaction.options.getString('id')!;
        const msg = getRecurringMessage(id);
        if (!msg || msg.guildId !== guildId) {
          return void interaction.reply({ embeds: [errorEmbed('Message récurrent introuvable.')], ephemeral: true });
        }
        msg.enabled = false;
        saveRecurringMessage(msg);
        await interaction.reply({ embeds: [successEmbed(`**${msg.name}** désactivé (configuration conservée).`)] });
      }

      else if (sub === 'preview') {
        const id = interaction.options.getString('id')!;
        const msg = getRecurringMessage(id);
        if (!msg || msg.guildId !== guildId) {
          return void interaction.reply({ embeds: [errorEmbed('Message récurrent introuvable.')], ephemeral: true });
        }

        if (msg.useEmbed) {
          const preview = new EmbedBuilder().setColor(msg.embedColor ?? 0x5865f2);
          if (msg.embedTitle) preview.setTitle(msg.embedTitle);
          if (msg.embedDescription) preview.setDescription(msg.embedDescription);
          else preview.setDescription(msg.content);
          preview.setTimestamp().setFooter({ text: `Message récurrent: ${msg.name}` });
          await interaction.reply({ content: '👁️ **Aperçu:**', embeds: [preview], ephemeral: true });
        } else {
          await interaction.reply({ content: `👁️ **Aperçu:**\n${msg.content}`, ephemeral: true });
        }
      }
    },
  },

  // ══════════════════════════════════════════════
  //  IA — MODE & CONFIG
  // ══════════════════════════════════════════════

  {
    data: new SlashCommandBuilder()
      .setName('aimode')
      .setDescription('Change la personnalité de l\'IA')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption(opt =>
        opt.setName('mode')
          .setDescription('Personnalité de l\'IA')
          .setRequired(true)
          .addChoices(
            { name: '😊 Gentil — sympa et bienveillant', value: 'gentil' },
            { name: '😈 Méchant — sarcastique et cinglant', value: 'mechant' },
            { name: '💼 Professionnel — formel et précis', value: 'pro' },
            { name: '😂 Drôle — humour et blagues', value: 'funny' },
            { name: '🧙 Sage — philosophique et profond', value: 'sage' },
            { name: '⚡ Direct — ultra-concis, pas de blabla', value: 'direct' },
          ),
      ),
    async execute(interaction) {
      const mode = interaction.options.getString('mode') as AIMode;
      const guildId = interaction.guildId!;
      const config = getAIConfig(guildId);
      const oldMode = config.mode;
      config.mode = mode;
      saveAIConfig(guildId, config);
      const modeData = AI_MODES[mode];
      const embed = new EmbedBuilder()
        .setColor(modeData.color)
        .setTitle(`🤖 Mode IA changé`)
        .setDescription(`L'IA est maintenant en mode **${modeData.label}** ${modeData.emoji}`)
        .addFields(
          { name: '⬅️ Ancien mode', value: AI_MODES[oldMode]?.label ?? oldMode, inline: true },
          { name: '✅ Nouveau mode', value: modeData.label, inline: true },
          { name: '📝 Description', value: modeData.prompt.slice(0, 120) + '...', inline: false },
        )
        .setFooter({ text: 'Le changement est immédiat pour toutes les conversations' })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    },
  },

  {
    data: new SlashCommandBuilder()
      .setName('aiconfig')
      .setDescription('Configure l\'IA du bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addSubcommand(sub =>
        sub.setName('enable')
          .setDescription('Active l\'IA'),
      )
      .addSubcommand(sub =>
        sub.setName('disable')
          .setDescription('Désactive l\'IA (le bot ne répondra plus aux mentions)'),
      )
      .addSubcommand(sub =>
        sub.setName('cooldown')
          .setDescription('Cooldown entre deux réponses IA par utilisateur')
          .addIntegerOption(o => o.setName('secondes').setDescription('Secondes (1-60)').setRequired(true).setMinValue(1).setMaxValue(60)),
      )
      .addSubcommand(sub =>
        sub.setName('status')
          .setDescription('Voir la configuration actuelle'),
      )
      .addSubcommand(sub =>
        sub.setName('resethistory')
          .setDescription('Réinitialise l\'historique de conversation d\'un utilisateur')
          .addUserOption(o => o.setName('utilisateur').setDescription('Utilisateur').setRequired(false)),
      ),
    async execute(interaction) {
      const sub = interaction.options.getSubcommand();
      const guildId = interaction.guildId!;
      const config = getAIConfig(guildId);

      if (sub === 'enable') {
        config.enabled = true;
        saveAIConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed('IA activée! Le bot répondra aux mentions.')] });
      }

      if (sub === 'disable') {
        config.enabled = false;
        saveAIConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed('IA désactivée. Le bot ne répondra plus aux mentions.')] });
      }

      if (sub === 'cooldown') {
        const sec = interaction.options.getInteger('secondes')!;
        config.cooldownSeconds = sec;
        saveAIConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Cooldown IA défini à **${sec} secondes**.`)] });
      }

      if (sub === 'status') {
        const modeData = AI_MODES[config.mode as AIMode] ?? AI_MODES.gentil;
        const embed = new EmbedBuilder()
          .setColor(modeData.color)
          .setTitle('🤖 Config IA')
          .addFields(
            { name: '🔌 Statut', value: config.enabled ? '🟢 Activée' : '🔴 Désactivée', inline: true },
            { name: '🎭 Mode', value: modeData.label, inline: true },
            { name: '⏱️ Cooldown', value: `**${config.cooldownSeconds ?? 5}s**`, inline: true },
          )
          .setFooter({ text: 'Utilisez /aimode pour changer la personnalité' });
        return void interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (sub === 'resethistory') {
        const target = interaction.options.getUser('utilisateur');
        if (target) {
          clearAllAIHistoryForUser(target.id, guildId);
          return void interaction.reply({ embeds: [successEmbed(`Historique de conversation de **${target.tag}** réinitialisé.`)] });
        } else {
          clearAllAIHistoryForUser('', guildId);
          return void interaction.reply({ embeds: [successEmbed('Tout l\'historique de conversations IA de ce serveur a été réinitialisé.')] });
        }
      }
    },
  },

  // ══════════════════════════════════════════════
  //  AUTO-DELETE MESSAGES
  // ══════════════════════════════════════════════

  {
    data: new SlashCommandBuilder()
      .setName('autodelete')
      .setDescription('Configure la suppression automatique des messages dans un salon')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addSubcommand(sub =>
        sub.setName('set')
          .setDescription('Configure l\'auto-suppression sur un salon')
          .addChannelOption(o => o.setName('salon').setDescription('Salon à surveiller').setRequired(true))
          .addIntegerOption(o => o.setName('secondes').setDescription('Supprimer après X secondes (5-86400)').setRequired(true).setMinValue(5).setMaxValue(86400))
          .addRoleOption(o => o.setName('role_exempt').setDescription('Rôle exempté de l\'auto-suppression').setRequired(false)),
      )
      .addSubcommand(sub =>
        sub.setName('enable')
          .setDescription('Active l\'auto-suppression'),
      )
      .addSubcommand(sub =>
        sub.setName('disable')
          .setDescription('Désactive l\'auto-suppression'),
      )
      .addSubcommand(sub =>
        sub.setName('status')
          .setDescription('Voir la configuration actuelle'),
      )
      .addSubcommand(sub =>
        sub.setName('remove')
          .setDescription('Supprime la configuration d\'auto-suppression'),
      ),
    async execute(interaction) {
      const sub = interaction.options.getSubcommand();
      const guildId = interaction.guildId!;

      if (sub === 'set') {
        const channel = interaction.options.getChannel('salon')!;
        const seconds = interaction.options.getInteger('secondes')!;
        const exemptRole = interaction.options.getRole('role_exempt');

        const config = getAutoDeleteConfig(guildId) ?? {
          enabled: true,
          channelId: '',
          deleteAfterSeconds: 75,
          ignoreRoles: [],
          ignoreBots: true,
        };

        config.enabled = true;
        config.channelId = channel.id;
        config.deleteAfterSeconds = seconds;
        if (exemptRole && !config.ignoreRoles.includes(exemptRole.id)) {
          config.ignoreRoles.push(exemptRole.id);
        }

        saveAutoDeleteConfig(guildId, config);

        function formatTime(s: number): string {
          if (s < 60) return `${s} seconde${s > 1 ? 's' : ''}`;
          if (s < 3600) return `${Math.floor(s / 60)} minute${Math.floor(s / 60) > 1 ? 's' : ''}`;
          if (s < 86400) return `${Math.floor(s / 3600)} heure${Math.floor(s / 3600) > 1 ? 's' : ''}`;
          return `${Math.floor(s / 86400)} jour${Math.floor(s / 86400) > 1 ? 's' : ''}`;
        }

        const embed = new EmbedBuilder()
          .setColor(0x00cc66)
          .setTitle('🗑️ Auto-Suppression Configurée')
          .addFields(
            { name: '📺 Salon surveillé', value: `<#${channel.id}>`, inline: true },
            { name: '⏱️ Suppression après', value: `**${formatTime(seconds)}** (${seconds}s)`, inline: true },
            { name: '🔌 Statut', value: '🟢 Activé', inline: true },
            { name: '🛡️ Rôles exemptés', value: config.ignoreRoles.length > 0 ? config.ignoreRoles.map(r => `<@&${r}>`).join(', ') : '_Aucun_', inline: false },
            { name: '⚠️ Important', value: 'Les messages dans ce salon seront automatiquement supprimés après le délai configuré. Le bot a besoin de la permission `Gérer les messages` dans ce salon.', inline: false },
          )
          .setTimestamp();
        return void interaction.reply({ embeds: [embed] });
      }

      if (sub === 'enable') {
        const config = getAutoDeleteConfig(guildId);
        if (!config) return void interaction.reply({ embeds: [errorEmbed('Aucune configuration trouvée. Utilise `/autodelete set` d\'abord.')], ephemeral: true });
        config.enabled = true;
        saveAutoDeleteConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Auto-suppression activée sur <#${config.channelId}>.`)] });
      }

      if (sub === 'disable') {
        const config = getAutoDeleteConfig(guildId);
        if (!config) return void interaction.reply({ embeds: [errorEmbed('Aucune configuration trouvée.')], ephemeral: true });
        config.enabled = false;
        saveAutoDeleteConfig(guildId, config);
        return void interaction.reply({ embeds: [successEmbed(`Auto-suppression désactivée (configuration conservée).`)] });
      }

      if (sub === 'status') {
        const config = getAutoDeleteConfig(guildId);
        if (!config) {
          return void interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setDescription('🗑️ Aucune configuration d\'auto-suppression sur ce serveur.\nUtilise `/autodelete set` pour en créer une.')] });
        }
        function formatTime(s: number): string {
          if (s < 60) return `${s}s`;
          if (s < 3600) return `${Math.floor(s / 60)}min`;
          return `${Math.floor(s / 3600)}h`;
        }
        const embed = new EmbedBuilder()
          .setColor(config.enabled ? 0x00cc66 : 0xff4444)
          .setTitle('🗑️ Auto-Suppression — Statut')
          .addFields(
            { name: '🔌 Statut', value: config.enabled ? '🟢 Activé' : '🔴 Désactivé', inline: true },
            { name: '📺 Salon', value: `<#${config.channelId}>`, inline: true },
            { name: '⏱️ Délai', value: `**${formatTime(config.deleteAfterSeconds)}** (${config.deleteAfterSeconds}s)`, inline: true },
            { name: '🛡️ Rôles exemptés', value: config.ignoreRoles.length > 0 ? config.ignoreRoles.map(r => `<@&${r}>`).join(', ') : '_Aucun_' },
          );
        return void interaction.reply({ embeds: [embed] });
      }

      if (sub === 'remove') {
        removeAutoDeleteConfig(guildId);
        return void interaction.reply({ embeds: [successEmbed('Configuration d\'auto-suppression supprimée.')] });
      }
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
