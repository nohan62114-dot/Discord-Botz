import { Client, GatewayIntentBits, Partials, Events, Collection, REST, Routes, ActivityType, ButtonInteraction, StringSelectMenuInteraction } from 'discord.js';
import { commands } from './commands.js';
import { registerEvents } from './events.js';
import { startGiveawayChecker } from './giveaway.js';
import { startRecurringChecker } from './recurring.js';
import { handleTicketButton, handleCategorySelect } from './tickets.js';
import { getTicket, addTicketMessage, getAutoDeleteConfig } from './data.js';
import { handleAIMention } from './ai.js';

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('❌ DISCORD_TOKEN manquant!');
  process.exit(1);
}

const tokenParts = token.split('.');
console.log(`🔍 Token chargé: ${token.slice(0, 10)}... (${token.length} car., ${tokenParts.length} parties)`);
if (tokenParts.length !== 3) {
  console.error('❌ Token invalide: doit avoir 3 parties séparées par des points');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildBans,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildInvites,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

const commandMap = new Collection<string, (typeof commands)[0]>();
for (const command of commands) {
  commandMap.set(command.data.name, command);
}

function getTotalMembers(c: Client): number {
  return c.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0);
}

function formatUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}j ${h % 24}h`;
  if (h > 0) return `${h}h ${m % 60}min`;
  return `${m}min ${s % 60}s`;
}

let presenceIndex = 0;
function updatePresence(c: Client) {
  const guildCount = c.guilds.cache.size;
  const memberCount = getTotalMembers(c);
  const ping = c.ws.ping;
  const uptime = formatUptime(process.uptime() * 1000);

  const statuses = [
    { name: `${guildCount} serveur${guildCount > 1 ? 's' : ''} | /help`, type: ActivityType.Watching },
    { name: `${memberCount} membre${memberCount > 1 ? 's' : ''} au total`, type: ActivityType.Watching },
    { name: `Ping: ${ping}ms | ${guildCount} serveurs`, type: ActivityType.Playing },
    { name: `En ligne depuis ${uptime}`, type: ActivityType.Custom },
    { name: `/help • /rank • /giveaway`, type: ActivityType.Listening },
  ];

  const status = statuses[presenceIndex % statuses.length];
  c.user?.setActivity(status.name, { type: status.type });
  presenceIndex++;
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Bot connecté en tant que ${readyClient.user.tag}`);
  console.log(`📊 ${commandMap.size} commandes chargées`);
  console.log(`🌐 ${readyClient.guilds.cache.size} serveur(s)`);
  console.log(`👥 ${getTotalMembers(readyClient)} membres au total`);

  updatePresence(readyClient);
  setInterval(() => updatePresence(readyClient), 20_000);

  const rest = new REST({ version: '10' }).setToken(token!);
  const commandsData = commands.map(c => c.data.toJSON());
  for (const guild of readyClient.guilds.cache.values()) {
    try {
      await rest.put(Routes.applicationGuildCommands(readyClient.user.id, guild.id), { body: commandsData });
      console.log(`✅ Commandes déployées sur: ${guild.name}`);
    } catch (err) {
      console.error(`❌ Erreur déploiement sur ${guild.name}:`, err);
    }
  }

  startGiveawayChecker(client);
  console.log('🎉 Vérificateur de giveaways démarré');

  startRecurringChecker(client);
  console.log('🔁 Vérificateur de messages récurrents démarré');
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isButton()) {
    const btn = interaction as ButtonInteraction;
    if (btn.customId.startsWith('ticket_')) {
      return void handleTicketButton(btn, client).catch(console.error);
    }
  }

  if (interaction.isStringSelectMenu()) {
    const sel = interaction as StringSelectMenuInteraction;
    if (sel.customId === 'ticket_category_select') {
      return void handleCategorySelect(sel, client).catch(console.error);
    }
  }

  if (!interaction.isChatInputCommand()) return;

  const command = commandMap.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction, client);
  } catch (error) {
    console.error(`❌ Erreur commande /${interaction.commandName}:`, error);
    const errorMsg = { content: '❌ Une erreur est survenue.', ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorMsg).catch(() => null);
    } else {
      await interaction.reply(errorMsg).catch(() => null);
    }
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot) return;

  // ── Ticket: log messages ──
  const ticket = getTicket(message.channelId);
  if (ticket?.status === 'open') {
    addTicketMessage(message.channelId, {
      authorTag: message.author.tag,
      authorId: message.author.id,
      content: message.content || '[attachment/embed]',
      timestamp: message.createdTimestamp,
    });
  }

  // ── AI: respond when bot is mentioned ──
  if (client.user && message.mentions.has(client.user.id)) {
    handleAIMention(message, client.user.id, message.guild.id).catch(console.error);
    return;
  }

  // ── Auto-delete: delete messages after configured time ──
  const adConfig = getAutoDeleteConfig(message.guild.id);
  if (adConfig?.enabled && adConfig.channelId === message.channelId) {
    const member = message.member;
    const hasExemptRole = member?.roles.cache.some(r => adConfig.ignoreRoles.includes(r.id)) ?? false;
    if (!hasExemptRole) {
      const delay = adConfig.deleteAfterSeconds * 1000;
      setTimeout(() => {
        message.delete().catch(() => null);
      }, delay);
    }
  }
});

client.on(Events.GuildCreate, async (guild) => {
  console.log(`📥 Nouveau serveur: ${guild.name} (${guild.id}) — total: ${client.guilds.cache.size} serveurs`);
  const rest = new REST({ version: '10' }).setToken(token!);
  const commandsData = commands.map(c => c.data.toJSON());
  await rest.put(Routes.applicationGuildCommands(client.user!.id, guild.id), { body: commandsData }).catch(console.error);
  updatePresence(client);
});

client.on(Events.GuildDelete, (guild) => {
  console.log(`📤 Serveur retiré: ${guild.name} — total: ${client.guilds.cache.size} serveurs`);
  updatePresence(client);
});

registerEvents(client);

client.login(token).catch(err => {
  console.error('❌ Impossible de se connecter:', err.message);
  process.exit(1);
});
