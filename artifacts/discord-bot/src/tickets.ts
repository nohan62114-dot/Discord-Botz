import {
  Client,
  Guild,
  User,
  TextChannel,
  CategoryChannel,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  PermissionFlagsBits,
  AttachmentBuilder,
  ButtonInteraction,
  StringSelectMenuInteraction,
  OverwriteType,
  ChannelType,
} from 'discord.js';
import {
  Ticket,
  TicketConfig,
  getTicketConfig,
  saveTicketConfig,
  getTicket,
  saveTicket,
  nextTicketId,
  getAllTickets,
  getOpenTicketsByUser,
  deleteTicketData,
} from './data.js';

export const PRIORITY_COLORS: Record<string, number> = {
  low: 0x57f287,
  medium: 0xfee75c,
  high: 0xff8800,
  urgent: 0xed4245,
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: '🟢 Faible',
  medium: '🟡 Moyen',
  high: '🟠 Élevé',
  urgent: '🔴 Urgent',
};

export const DEFAULT_CATEGORIES = [
  { id: 'support', label: '🛠️ Support Général', emoji: '🛠️', description: 'Aide générale et questions' },
  { id: 'report', label: '🐛 Signalement', emoji: '🐛', description: 'Signaler un bug ou un utilisateur' },
  { id: 'appeal', label: '⚖️ Appel de sanction', emoji: '⚖️', description: 'Contester un ban ou un mute' },
  { id: 'partnership', label: '🤝 Partenariat', emoji: '🤝', description: 'Proposer un partenariat' },
  { id: 'other', label: '📋 Autre', emoji: '📋', description: 'Autre demande' },
];

function padTicketId(n: number): string {
  return String(n).padStart(4, '0');
}

export function buildTicketPanel(config: TicketConfig, guild: Guild): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎫 Système de Tickets')
    .setDescription(
      `Bienvenue sur le support de **${guild.name}**!\n\n` +
      `Pour créer un ticket, clique sur le bouton ci-dessous.\n` +
      `Notre équipe répondra dans les meilleurs délais.\n\n` +
      `> 📋 Décris ton problème avec le plus de détails possible\n` +
      `> 🚫 Un seul ticket à la fois par utilisateur\n` +
      `> ⏱️ Temps de réponse moyen : quelques heures`,
    )
    .setThumbnail(guild.iconURL({ size: 256 }) ?? null)
    .setFooter({ text: `${guild.name} • Support 24/7` })
    .setTimestamp();

  const cats = config.categories?.length
    ? config.categories.map(id => DEFAULT_CATEGORIES.find(c => c.id === id) ?? { id, label: id, emoji: '📋', description: id })
    : DEFAULT_CATEGORIES;

  const openBtn = new ButtonBuilder()
    .setCustomId('ticket_open')
    .setLabel('Ouvrir un ticket')
    .setEmoji('🎫')
    .setStyle(ButtonStyle.Primary);

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(openBtn);

  if (cats.length >= 2) {
    const select = new StringSelectMenuBuilder()
      .setCustomId('ticket_category_select')
      .setPlaceholder('📂 Choisir une catégorie...')
      .addOptions(
        cats.slice(0, 25).map(c =>
          new StringSelectMenuOptionBuilder()
            .setLabel(c.label)
            .setValue(c.id)
            .setDescription(c.description)
            .setEmoji(c.emoji),
        ),
      );

    embed.setDescription(
      `Bienvenue sur le support de **${guild.name}**!\n\n` +
      `Sélectionne la catégorie de ta demande dans le menu ci-dessous, puis clique sur **Ouvrir un ticket**.\n\n` +
      cats.slice(0, 25).map(c => `${c.emoji} **${c.label.replace(/^[^\s]+\s/, '')}** — ${c.description}`).join('\n') +
      `\n\n> 🚫 Un seul ticket à la fois par utilisateur\n> ⏱️ Temps de réponse moyen : quelques heures`,
    );

    const row2 = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
    return { embeds: [embed], components: [row2, row1] };
  }

  return { embeds: [embed], components: [row1] };
}

export function buildTicketControlPanel(ticket: Ticket): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const cat = DEFAULT_CATEGORIES.find(c => c.id === ticket.category);
  const catLabel = cat?.label ?? ticket.category;

  const embed = new EmbedBuilder()
    .setColor(PRIORITY_COLORS[ticket.priority])
    .setTitle(`🎫 Ticket #${padTicketId(ticket.id)}`)
    .addFields(
      { name: '👤 Ouvert par', value: `<@${ticket.userId}>`, inline: true },
      { name: '📂 Catégorie', value: catLabel, inline: true },
      { name: '⚡ Priorité', value: PRIORITY_LABELS[ticket.priority], inline: true },
      {
        name: '👷 Claim',
        value: ticket.claimedBy ? `<@${ticket.claimedBy}> (${ticket.claimedByTag})` : '_Non claim_',
        inline: true,
      },
      { name: '📅 Créé', value: `<t:${Math.floor(ticket.createdAt / 1000)}:R>`, inline: true },
      { name: '📊 Statut', value: ticket.status === 'open' ? '🟢 Ouvert' : '🔴 Fermé', inline: true },
    )
    .setFooter({ text: `ID: ${ticket.channelId}` })
    .setTimestamp();

  const closeBtn = new ButtonBuilder()
    .setCustomId('ticket_close_request')
    .setLabel('Fermer')
    .setEmoji('🔒')
    .setStyle(ButtonStyle.Danger);

  const claimBtn = new ButtonBuilder()
    .setCustomId('ticket_claim')
    .setLabel(ticket.claimedBy ? 'Unclaim' : 'Claim')
    .setEmoji('👤')
    .setStyle(ticket.claimedBy ? ButtonStyle.Secondary : ButtonStyle.Success);

  const priorityBtn = new ButtonBuilder()
    .setCustomId('ticket_priority_cycle')
    .setLabel('Priorité')
    .setEmoji('⚡')
    .setStyle(ButtonStyle.Secondary);

  const addUserBtn = new ButtonBuilder()
    .setCustomId('ticket_info')
    .setLabel('Infos')
    .setEmoji('ℹ️')
    .setStyle(ButtonStyle.Secondary);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(closeBtn, claimBtn, priorityBtn, addUserBtn);
  return { embeds: [embed], components: [row] };
}

export function buildClosedPanel(ticket: Ticket): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`🔒 Ticket #${padTicketId(ticket.id)} — Fermé`)
    .addFields(
      { name: '👤 Ouvert par', value: `<@${ticket.userId}>`, inline: true },
      { name: '🔒 Fermé par', value: ticket.closedByTag ?? 'Inconnu', inline: true },
      { name: '📅 Durée', value: ticket.closedAt ? `<t:${Math.floor(ticket.createdAt / 1000)}:R>` : '—', inline: true },
      { name: '💬 Messages', value: `${ticket.messageLog.length}`, inline: true },
    )
    .setFooter({ text: 'Ce ticket est archivé. Vous pouvez le rouvrir ou le supprimer.' })
    .setTimestamp();

  const reopenBtn = new ButtonBuilder()
    .setCustomId('ticket_reopen')
    .setLabel('Réouvrir')
    .setEmoji('🔓')
    .setStyle(ButtonStyle.Success);

  const deleteBtn = new ButtonBuilder()
    .setCustomId('ticket_delete')
    .setLabel('Supprimer')
    .setEmoji('🗑️')
    .setStyle(ButtonStyle.Danger);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(reopenBtn, deleteBtn);
  return { embeds: [embed], components: [row] };
}

export function generateTranscript(ticket: Ticket): Buffer {
  const lines: string[] = [
    `╔══════════════════════════════════════════════════════════╗`,
    `║              TRANSCRIPT — TICKET #${padTicketId(ticket.id).padEnd(26)}║`,
    `╚══════════════════════════════════════════════════════════╝`,
    ``,
    `Serveur      : ${ticket.guildId}`,
    `Catégorie    : ${ticket.category}`,
    `Ouvert par   : ${ticket.userTag} (${ticket.userId})`,
    `Priorité     : ${ticket.priority}`,
    `Claim        : ${ticket.claimedByTag ?? 'Non claim'}`,
    `Ouvert le    : ${new Date(ticket.createdAt).toLocaleString('fr-FR')}`,
    `Fermé le     : ${ticket.closedAt ? new Date(ticket.closedAt).toLocaleString('fr-FR') : '—'}`,
    `Fermé par    : ${ticket.closedByTag ?? '—'}`,
    `Participants : ${[...new Set([ticket.userId, ...ticket.participants])].join(', ')}`,
    ``,
    `══════════════════════ MESSAGES ══════════════════════`,
    ``,
  ];

  for (const msg of ticket.messageLog) {
    const d = new Date(msg.timestamp).toLocaleString('fr-FR');
    lines.push(`[${d}] ${msg.authorTag}: ${msg.content}`);
  }

  lines.push('');
  lines.push(`══════════════════════════════════════════════════════`);
  lines.push(`Transcript généré le ${new Date().toLocaleString('fr-FR')}`);

  return Buffer.from(lines.join('\n'), 'utf-8');
}

export async function createTicket(
  client: Client,
  guild: Guild,
  user: User,
  category: string,
): Promise<{ success: boolean; error?: string; channel?: TextChannel }> {
  const guildId = guild.id;
  const config = getTicketConfig(guildId);

  const open = getOpenTicketsByUser(guildId, user.id);
  if (open.length >= (config.maxTicketsPerUser ?? 1)) {
    return {
      success: false,
      error: `❌ Tu as déjà **${open.length}** ticket(s) ouvert(s). Règle-les avant d'en ouvrir un nouveau.\n\n${open.map(t => `<#${t.channelId}>`).join('\n')}`,
    };
  }

  const id = nextTicketId(guildId);
  const channelName = `ticket-${padTicketId(id)}-${user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`;

  const permOverwrites: { id: string; type: OverwriteType; allow?: bigint[]; deny?: bigint[] }[] = [
    { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, type: OverwriteType.Member, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
  ];

  if (config.supportRoleId) {
    permOverwrites.push({
      id: config.supportRoleId,
      type: OverwriteType.Role,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles],
    });
  }

  if (client.user) {
    permOverwrites.push({
      id: client.user.id,
      type: OverwriteType.Member,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }

  let parentId: string | undefined = config.categoryId;
  if (!parentId) {
    const existing = guild.channels.cache.find(c => c.name === '📩 tickets' && c.type === ChannelType.GuildCategory);
    if (existing) {
      parentId = existing.id;
    } else {
      const newCat = await guild.channels.create({ name: '📩 tickets', type: ChannelType.GuildCategory }).catch(() => null);
      if (newCat) {
        parentId = newCat.id;
        config.categoryId = newCat.id;
        saveTicketConfig(guildId, config);
      }
    }
  }

  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: parentId,
    topic: `Ticket #${padTicketId(id)} | ${user.tag} | Catégorie: ${category}`,
    permissionOverwrites: permOverwrites,
  }).catch(() => null) as TextChannel | null;

  if (!channel) {
    return { success: false, error: '❌ Impossible de créer le salon. Vérifie mes permissions.' };
  }

  const ticket: Ticket = {
    id,
    channelId: channel.id,
    userId: user.id,
    userTag: user.tag,
    guildId,
    category,
    status: 'open',
    priority: 'low',
    createdAt: Date.now(),
    participants: [],
    messageLog: [],
  };

  saveTicket(ticket);

  const cat = DEFAULT_CATEGORIES.find(c => c.id === category);
  const catLabel = cat?.label ?? category;

  const welcomeEmbed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`🎫 Ticket #${padTicketId(id)} — ${catLabel}`)
    .setDescription(
      `Bienvenue <@${user.id}>! 👋\n\n` +
      `Un membre du **staff** va te répondre dans les meilleurs délais.\n\n` +
      `> 📝 **Décris ton problème** avec le plus de détails possible\n` +
      `> 📎 Tu peux **joindre des fichiers** ou des screenshots\n` +
      `> 🚫 **N'ajoute pas d'autres membres** sans accord du staff`,
    )
    .addFields(
      { name: '📂 Catégorie', value: catLabel, inline: true },
      { name: '⚡ Priorité', value: PRIORITY_LABELS['low'], inline: true },
      { name: '👷 Staff en charge', value: '_Non assigné_', inline: true },
    )
    .setFooter({ text: `Ticket ouvert par ${user.tag}` })
    .setTimestamp();

  const closeBtn = new ButtonBuilder()
    .setCustomId('ticket_close_request')
    .setLabel('Fermer le ticket')
    .setEmoji('🔒')
    .setStyle(ButtonStyle.Danger);

  const claimBtn = new ButtonBuilder()
    .setCustomId('ticket_claim')
    .setLabel('Claim')
    .setEmoji('👤')
    .setStyle(ButtonStyle.Success);

  const priorityBtn = new ButtonBuilder()
    .setCustomId('ticket_priority_cycle')
    .setLabel('Priorité')
    .setEmoji('⚡')
    .setStyle(ButtonStyle.Secondary);

  const infoBtn = new ButtonBuilder()
    .setCustomId('ticket_info')
    .setLabel('Infos')
    .setEmoji('ℹ️')
    .setStyle(ButtonStyle.Secondary);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(closeBtn, claimBtn, priorityBtn, infoBtn);

  await channel.send({
    content: `<@${user.id}>${config.supportRoleId ? ` <@&${config.supportRoleId}>` : ''}`,
    embeds: [welcomeEmbed],
    components: [row],
  });

  return { success: true, channel };
}

export async function closeTicket(
  channel: TextChannel,
  ticket: Ticket,
  closedBy: User,
  logChannelId?: string,
  client?: Client,
) {
  ticket.status = 'closed';
  ticket.closedAt = Date.now();
  ticket.closedByTag = closedBy.tag;
  saveTicket(ticket);

  const transcriptBuffer = generateTranscript(ticket);
  const attachment = new AttachmentBuilder(transcriptBuffer, {
    name: `transcript-ticket-${padTicketId(ticket.id)}.txt`,
  });

  await channel.permissionOverwrites.edit(ticket.userId, {
    SendMessages: false,
  }).catch(() => null);

  if (ticket.participants) {
    for (const pid of ticket.participants) {
      await channel.permissionOverwrites.edit(pid, { SendMessages: false }).catch(() => null);
    }
  }

  const { embeds, components } = buildClosedPanel(ticket);

  const closedEmbed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle('🔒 Ticket fermé')
    .setDescription(`Ce ticket a été fermé par **${closedBy.tag}**\n\nTu peux le rouvrir ou le supprimer avec les boutons ci-dessous.`)
    .setTimestamp();

  await channel.send({ embeds: [closedEmbed, ...embeds], components });

  if (logChannelId && client) {
    const logChan = client.channels.cache.get(logChannelId) as TextChannel | undefined;
    if (logChan) {
      const logEmbed = new EmbedBuilder()
        .setColor(0xed4245)
        .setTitle(`📋 Transcript — Ticket #${padTicketId(ticket.id)}`)
        .addFields(
          { name: '👤 Ouvert par', value: `${ticket.userTag} (${ticket.userId})`, inline: true },
          { name: '🔒 Fermé par', value: closedBy.tag, inline: true },
          { name: '📂 Catégorie', value: ticket.category, inline: true },
          { name: '👷 Claim', value: ticket.claimedByTag ?? '—', inline: true },
          { name: '💬 Messages', value: `${ticket.messageLog.length}`, inline: true },
          { name: '⏱️ Durée', value: ticket.closedAt ? `<t:${Math.floor(ticket.createdAt / 1000)}:R>` : '—', inline: true },
        )
        .setFooter({ text: `Salon: #${channel.name}` })
        .setTimestamp();

      await logChan.send({ embeds: [logEmbed], files: [attachment] }).catch(() => null);
    }
  }
}

const priorityCycle: Ticket['priority'][] = ['low', 'medium', 'high', 'urgent'];

export async function handleTicketButton(interaction: ButtonInteraction, client: Client) {
  const { customId, guild, channel, user } = interaction;
  if (!guild || !channel) return;

  if (customId === 'ticket_open') {
    await interaction.deferReply({ ephemeral: true });
    const config = getTicketConfig(guild.id);
    const cats = config.categories?.length ? config.categories : DEFAULT_CATEGORIES.map(c => c.id);
    if (cats.length === 1) {
      const result = await createTicket(client, guild, user, cats[0]);
      if (!result.success) {
        return void interaction.editReply({ content: result.error });
      }
      return void interaction.editReply({ content: `✅ Ton ticket a été créé : <#${result.channel!.id}>` });
    }
    const select = new StringSelectMenuBuilder()
      .setCustomId('ticket_category_select')
      .setPlaceholder('📂 Choisir une catégorie...')
      .addOptions(
        DEFAULT_CATEGORIES.filter(c => cats.includes(c.id)).map(c =>
          new StringSelectMenuOptionBuilder()
            .setLabel(c.label)
            .setValue(c.id)
            .setDescription(c.description)
            .setEmoji(c.emoji),
        ),
      );
    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
    return void interaction.editReply({
      content: '📂 Choisir la catégorie de ta demande :',
      components: [row],
    });
  }

  if (customId === 'ticket_close_request') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ce salon n\'est pas un ticket.', ephemeral: true });

    const confirmEmbed = new EmbedBuilder()
      .setColor(0xfee75c)
      .setTitle('⚠️ Confirmer la fermeture')
      .setDescription('Veux-tu vraiment fermer ce ticket?\n\nUn transcript sera généré et envoyé dans le salon de logs.');

    const confirmBtn = new ButtonBuilder().setCustomId('ticket_close_confirm').setLabel('Confirmer').setEmoji('✅').setStyle(ButtonStyle.Danger);
    const cancelBtn = new ButtonBuilder().setCustomId('ticket_close_cancel').setLabel('Annuler').setEmoji('❌').setStyle(ButtonStyle.Secondary);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(confirmBtn, cancelBtn);
    return void interaction.reply({ embeds: [confirmEmbed], components: [row], ephemeral: false });
  }

  if (customId === 'ticket_close_confirm') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    await interaction.deferUpdate();
    const config = getTicketConfig(guild.id);
    await closeTicket(channel as TextChannel, ticket, user, config.logChannelId, client);
    return;
  }

  if (customId === 'ticket_close_cancel') {
    return void interaction.update({ content: '✅ Fermeture annulée.', embeds: [], components: [] });
  }

  if (customId === 'ticket_claim') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    const config = getTicketConfig(guild.id);
    const hasPerm = config.supportRoleId
      ? (interaction.member as any)?.roles?.cache?.has(config.supportRoleId) || (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator)
      : (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator);
    if (!hasPerm) return void interaction.reply({ content: '❌ Seul le staff peut claim un ticket.', ephemeral: true });

    if (ticket.claimedBy === user.id) {
      ticket.claimedBy = undefined;
      ticket.claimedByTag = undefined;
      saveTicket(ticket);
      await interaction.reply({ content: '✅ Tu as unclaim ce ticket.', ephemeral: true });
    } else {
      ticket.claimedBy = user.id;
      ticket.claimedByTag = user.tag;
      saveTicket(ticket);
      const claimEmbed = new EmbedBuilder()
        .setColor(0x00cc66)
        .setDescription(`👤 **${user.tag}** a pris en charge ce ticket!`);
      await interaction.reply({ embeds: [claimEmbed] });
    }
    return;
  }

  if (customId === 'ticket_priority_cycle') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    const config = getTicketConfig(guild.id);
    const hasPerm = config.supportRoleId
      ? (interaction.member as any)?.roles?.cache?.has(config.supportRoleId) || (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator)
      : (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator);
    if (!hasPerm) return void interaction.reply({ content: '❌ Seul le staff peut changer la priorité.', ephemeral: true });

    const current = priorityCycle.indexOf(ticket.priority);
    const next = priorityCycle[(current + 1) % priorityCycle.length];
    ticket.priority = next;
    saveTicket(ticket);

    await channel.edit({ topic: `Ticket #${padTicketId(ticket.id)} | ${ticket.userTag} | Priorité: ${next.toUpperCase()} | Catégorie: ${ticket.category}` }).catch(() => null);

    const embed = new EmbedBuilder()
      .setColor(PRIORITY_COLORS[next])
      .setDescription(`⚡ Priorité changée : **${PRIORITY_LABELS[next]}**`);
    return void interaction.reply({ embeds: [embed] });
  }

  if (customId === 'ticket_info') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    const cat = DEFAULT_CATEGORIES.find(c => c.id === ticket.category);
    const embed = new EmbedBuilder()
      .setColor(PRIORITY_COLORS[ticket.priority])
      .setTitle(`ℹ️ Infos — Ticket #${padTicketId(ticket.id)}`)
      .addFields(
        { name: '👤 Ouvert par', value: `<@${ticket.userId}> (${ticket.userTag})`, inline: true },
        { name: '📂 Catégorie', value: cat?.label ?? ticket.category, inline: true },
        { name: '⚡ Priorité', value: PRIORITY_LABELS[ticket.priority], inline: true },
        { name: '👷 Claim', value: ticket.claimedBy ? `<@${ticket.claimedBy}> (${ticket.claimedByTag})` : '—', inline: true },
        { name: '📅 Créé', value: `<t:${Math.floor(ticket.createdAt / 1000)}:F>`, inline: true },
        { name: '💬 Messages', value: `${ticket.messageLog.length}`, inline: true },
        { name: '👥 Participants', value: ticket.participants.length > 0 ? ticket.participants.map(p => `<@${p}>`).join(', ') : '—', inline: false },
      )
      .setTimestamp();
    return void interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (customId === 'ticket_reopen') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    const config = getTicketConfig(guild.id);
    const hasPerm = config.supportRoleId
      ? (interaction.member as any)?.roles?.cache?.has(config.supportRoleId) || (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator)
      : (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator);
    if (!hasPerm) return void interaction.reply({ content: '❌ Seul le staff peut réouvrir un ticket.', ephemeral: true });

    ticket.status = 'open';
    ticket.closedAt = undefined;
    saveTicket(ticket);

    await channel.permissionOverwrites.edit(ticket.userId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
    }).catch(() => null);

    const reopenEmbed = new EmbedBuilder()
      .setColor(0x00cc66)
      .setTitle('🔓 Ticket réouvert')
      .setDescription(`Ce ticket a été réouvert par **${user.tag}**`)
      .setTimestamp();

    const closeBtn = new ButtonBuilder()
      .setCustomId('ticket_close_request')
      .setLabel('Fermer le ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger);

    const claimBtn = new ButtonBuilder()
      .setCustomId('ticket_claim')
      .setLabel('Claim')
      .setEmoji('👤')
      .setStyle(ButtonStyle.Success);

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(closeBtn, claimBtn);
    return void interaction.reply({ embeds: [reopenEmbed], components: [row] });
  }

  if (customId === 'ticket_delete') {
    const ticket = getTicket(channel.id);
    if (!ticket) return void interaction.reply({ content: '❌ Ticket introuvable.', ephemeral: true });
    const config = getTicketConfig(guild.id);
    const hasPerm = config.supportRoleId
      ? (interaction.member as any)?.roles?.cache?.has(config.supportRoleId) || (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator)
      : (interaction.member as any)?.permissions?.has?.(PermissionFlagsBits.Administrator);
    if (!hasPerm) return void interaction.reply({ content: '❌ Seul le staff peut supprimer un ticket.', ephemeral: true });

    await interaction.reply({ content: `🗑️ Ce salon sera supprimé dans **5 secondes**...` });
    setTimeout(async () => {
      deleteTicketData(channel.id);
      await channel.delete(`Ticket supprimé par ${user.tag}`).catch(() => null);
    }, 5000);
    return;
  }
}

export async function handleCategorySelect(interaction: StringSelectMenuInteraction, client: Client) {
  if (interaction.customId !== 'ticket_category_select') return;
  await interaction.deferUpdate();
  const category = interaction.values[0];
  const result = await createTicket(client, interaction.guild!, interaction.user, category);
  if (!result.success) {
    return void interaction.followUp({ content: result.error, ephemeral: true });
  }
  return void interaction.followUp({ content: `✅ Ton ticket a été créé : <#${result.channel!.id}>`, ephemeral: true });
}
