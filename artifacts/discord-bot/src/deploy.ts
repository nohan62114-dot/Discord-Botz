import { REST, Routes } from 'discord.js';
import { commands } from './commands.js';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('DISCORD_TOKEN manquant');

const rest = new REST({ version: '10' }).setToken(token);

async function deploy() {
  const clientId = process.env.CLIENT_ID;
  const guildId = process.env.GUILD_ID;

  const commandsData = commands.map(c => c.data.toJSON());

  if (guildId) {
    console.log(`Déploiement de ${commandsData.length} commandes sur le serveur ${guildId}...`);
    await rest.put(Routes.applicationGuildCommands(clientId!, guildId), { body: commandsData });
    console.log('Commandes déployées sur le serveur (instantané)!');
  } else {
    console.log(`Déploiement global de ${commandsData.length} commandes...`);
    await rest.put(Routes.applicationCommands(clientId!), { body: commandsData });
    console.log('Commandes déployées globalement (peut prendre 1h)!');
  }
}

deploy().catch(console.error);
