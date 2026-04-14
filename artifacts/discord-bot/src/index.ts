import { Client, GatewayIntentBits, Partials, Events, Collection, REST, Routes, ActivityType } from 'discord.js';
import { commands } from './commands.js';
import { registerEvents } from './events.js';
import { startGiveawayChecker } from './giveaway.js';

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('❌ DISCORD_TOKEN manquant dans les variables d\'environnement!');
  process.exit(1);
}

const tokenParts = token.split('.');
console.log(`🔍 Token chargé: ${token.slice(0, 10)}... (${token.length} caractères, ${tokenParts.length} parties séparées par des points)`);
if (tokenParts.length !== 3) {
  console.error(`❌ Token invalide: il faut 3 parties séparées par des points, mais on en a ${tokenParts.length}`);
  console.error('Un token Discord valide ressemble à: XXXXXXXXXX.YYYYYY.ZZZZZZZZ');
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
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

const commandMap = new Collection<string, (typeof commands)[0]>();
for (const command of commands) {
  commandMap.set(command.data.name, command);
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Bot connecté en tant que ${readyClient.user.tag}`);
  console.log(`📊 ${commandMap.size} commandes chargées`);
  console.log(`🌐 ${readyClient.guilds.cache.size} serveur(s)`);

  readyClient.user.setActivity('🎮 /help pour les commandes', { type: ActivityType.Watching });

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
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const command = commandMap.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction, client);
  } catch (error) {
    console.error(`❌ Erreur commande /${interaction.commandName}:`, error);
    const errorMsg = { content: '❌ Une erreur est survenue lors de l\'exécution de cette commande.', ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorMsg).catch(() => null);
    } else {
      await interaction.reply(errorMsg).catch(() => null);
    }
  }
});

client.on(Events.GuildCreate, async (guild) => {
  console.log(`📥 Nouveau serveur: ${guild.name} (${guild.id})`);
  const rest = new REST({ version: '10' }).setToken(token!);
  const commandsData = commands.map(c => c.data.toJSON());
  await rest.put(Routes.applicationGuildCommands(client.user!.id, guild.id), { body: commandsData }).catch(console.error);
});

registerEvents(client);

client.login(token).catch(err => {
  console.error('❌ Impossible de se connecter:', err.message);
  process.exit(1);
});
