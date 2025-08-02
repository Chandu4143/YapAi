import { REST, Routes } from 'discord.js';
import { loadConfig } from './utils/config.js';
import { logger } from './utils/logger.js';
import yapCommand from './commands/yap.js';

/**
 * Collect all commands from the commands directory
 * @returns {Array} Array of command data objects
 */
function collectCommands() {
    const commands = [];
    
    // Add the yap command
    commands.push(yapCommand.data.toJSON());
    
    logger.info('Collected commands for registration', {
        commandCount: commands.length,
        commands: commands.map(cmd => cmd.name)
    });
    
    return commands;
}

/**
 * Deploy slash commands to Discord
 * @param {string} token - Discord bot token
 * @param {string} clientId - Discord application client ID
 * @param {Array} commands - Array of command data objects
 */
async function deployCommands(token, clientId, commands) {
    // Construct and prepare an instance of the REST module
    const rest = new REST().setToken(token);

    try {
        logger.info('Started refreshing application (/) commands...');

        // The put method is used to fully refresh all commands in the guild with the current set
        const data = await rest.put(
            Routes.applicationCommands(clientId),
            { body: commands }
        );

        logger.info('Successfully reloaded application (/) commands', {
            commandCount: data.length,
            commands: data.map(cmd => cmd.name)
        });
        
        return data;
    } catch (error) {
        logger.error('Failed to deploy commands', error);
        throw error;
    }
}

/**
 * Main function to register slash commands with Discord
 */
async function main() {
    try {
        logger.info('Starting command deployment process...');
        
        // Load and validate configuration
        const config = loadConfig();
        if (!config) {
            logger.error('Failed to load configuration, cannot deploy commands');
            process.exit(1);
        }
        
        // Collect all commands
        const commands = collectCommands();
        
        if (commands.length === 0) {
            logger.warn('No commands found to deploy');
            return;
        }
        
        // Deploy commands to Discord
        await deployCommands(config.DISCORD_TOKEN, config.CLIENT_ID, commands);
        
        logger.info('Command deployment completed successfully');
        
    } catch (error) {
        logger.error('Command deployment failed', error);
        process.exit(1);
    }
}

// Run the deployment if this script is executed directly
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

if (process.argv[1] === __filename) {
    main();
}

export { collectCommands, deployCommands };