import { Client, GatewayIntentBits, Collection } from 'discord.js';
import { loadConfig } from './utils/config.js';
import { logger } from './utils/logger.js';
import yapCommand from './commands/yap.js';

/**
 * Initialize Discord client with proper intents
 * @returns {Client} Configured Discord client
 */
function createDiscordClient() {
    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.MessageContent
        ]
    });

    // Create a collection to store commands
    client.commands = new Collection();

    return client;
}

/**
 * Register command handlers with the Discord client
 * @param {Client} client - Discord client instance
 */
function registerCommandHandlers(client) {
    // Add the yap command to the client's command collection
    client.commands.set(yapCommand.data.name, yapCommand);

    logger.info('Registered command handlers', {
        commandCount: client.commands.size,
        commands: Array.from(client.commands.keys())
    });
}

/**
 * Set up event handlers for the Discord client
 * @param {Client} client - Discord client instance
 */
function setupEventHandlers(client) {
    // Bot ready event handler with startup logging
    client.once('ready', () => {
        logger.info('Bot successfully initialized and ready', {
            botTag: client.user.tag,
            botId: client.user.id,
            guildCount: client.guilds.cache.size,
            timestamp: new Date().toISOString()
        });
    });

    // Handle slash command interactions with enhanced monitoring
    client.on('interactionCreate', async (interaction) => {
        if (!interaction.isChatInputCommand()) return;

        const command = client.commands.get(interaction.commandName);

        if (!command) {
            logger.warn('Unknown command received', {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId
            });
            return;
        }

        const commandStartTime = Date.now();

        try {
            await command.execute(interaction);

            // Log successful command execution at the handler level
            const executionTime = Date.now() - commandStartTime;
            logger.debug('Command handler completed successfully', {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId,
                executionTime
            });

        } catch (error) {
            const executionTime = Date.now() - commandStartTime;

            logger.error('Error executing command', error, {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId,
                executionTime,
                errorType: error.constructor.name
            });

            // Attempt to respond to the user if possible
            const errorMessage = 'There was an error while executing this command!';
            const discordApiStartTime = Date.now();

            try {
                if (interaction.replied || interaction.deferred) {
                    await interaction.followUp({ content: errorMessage, ephemeral: true });
                } else {
                    await interaction.reply({ content: errorMessage, ephemeral: true });
                }

                const discordApiTime = Date.now() - discordApiStartTime;
                logger.logApiCall('discord', 'errorResponse', true, discordApiTime, {
                    userId: interaction.user.id,
                    commandName: interaction.commandName,
                    responseType: interaction.replied || interaction.deferred ? 'followUp' : 'reply'
                });

            } catch (responseError) {
                const discordApiTime = Date.now() - discordApiStartTime;
                logger.logApiCall('discord', 'errorResponse', false, discordApiTime, {
                    userId: interaction.user.id,
                    commandName: interaction.commandName,
                    errorMessage: responseError.message
                });

                logger.error('Failed to send error response to user', responseError);
            }
        }
    });

    // Enhanced Discord client error handling
    client.on('error', async (error) => {
        logger.error('Discord client error detected', error, {
            errorCode: error.code,
            errorMessage: error.message,
            consecutiveErrors: errorRecovery.consecutiveErrors
        });

        // Attempt recovery for connection-related errors
        if (error.code === 'ECONNRESET' || error.code === 'ENOTFOUND' ||
            error.code === 'TOKEN_INVALID' || error.message.includes('WebSocket')) {
            await attemptErrorRecovery(client, 'discord_connection');
        }
    });

    // Handle warnings with enhanced logging
    client.on('warn', (warning) => {
        logger.warn('Discord client warning', {
            warning,
            timestamp: new Date().toISOString()
        });
    });

    // Handle disconnect events
    client.on('disconnect', (event) => {
        logger.warn('Discord client disconnected', {
            code: event.code,
            reason: event.reason,
            wasClean: event.wasClean
        });
    });

    // Handle reconnecting events
    client.on('reconnecting', () => {
        logger.info('Discord client attempting to reconnect...');
    });

    // Handle resume events
    client.on('resume', (replayed) => {
        logger.info('Discord client connection resumed', {
            replayedEvents: replayed
        });
        resetErrorRecovery(); // Reset error state on successful reconnection
    });
}

/**
 * Error recovery state tracking
 */
const errorRecovery = {
    consecutiveErrors: 0,
    lastErrorTime: null,
    maxConsecutiveErrors: 5,
    errorCooldownMs: 60000, // 1 minute
    isInRecoveryMode: false
};

/**
 * Reset error recovery state
 */
function resetErrorRecovery() {
    errorRecovery.consecutiveErrors = 0;
    errorRecovery.lastErrorTime = null;
    errorRecovery.isInRecoveryMode = false;
    logger.info('Error recovery state reset');
}

/**
 * Check if we should attempt error recovery
 * @returns {boolean} Whether recovery should be attempted
 */
function shouldAttemptRecovery() {
    const now = Date.now();

    // If we haven't had errors recently, reset the counter
    if (errorRecovery.lastErrorTime && (now - errorRecovery.lastErrorTime) > errorRecovery.errorCooldownMs) {
        resetErrorRecovery();
    }

    errorRecovery.consecutiveErrors++;
    errorRecovery.lastErrorTime = now;

    // If we've had too many consecutive errors, enter recovery mode
    if (errorRecovery.consecutiveErrors >= errorRecovery.maxConsecutiveErrors) {
        errorRecovery.isInRecoveryMode = true;
        logger.error('Entering error recovery mode due to consecutive failures', {
            consecutiveErrors: errorRecovery.consecutiveErrors,
            maxAllowed: errorRecovery.maxConsecutiveErrors
        });
        return false;
    }

    return true;
}

/**
 * Attempt to recover from critical errors
 * @param {Client} client - Discord client instance
 * @param {string} errorType - Type of error that occurred
 * @returns {Promise<boolean>} Whether recovery was successful
 */
async function attemptErrorRecovery(client, errorType) {
    if (!shouldAttemptRecovery()) {
        logger.error('Skipping recovery attempt due to too many consecutive errors');
        return false;
    }

    logger.info(`Attempting error recovery for ${errorType}...`);

    try {
        // For Discord connection errors, try to reconnect
        if (errorType === 'discord_connection' && client) {
            if (client.readyAt) {
                logger.info('Discord client appears to be connected, no recovery needed');
                resetErrorRecovery();
                return true;
            }

            logger.info('Attempting to reconnect Discord client...');
            const config = loadConfig();
            if (config && config.DISCORD_TOKEN) {
                await client.login(config.DISCORD_TOKEN);
                logger.info('Discord client reconnection successful');
                resetErrorRecovery();
                return true;
            }
        }

        // For other critical errors, log and continue
        logger.warn(`No specific recovery mechanism for ${errorType}, continuing...`);
        return false;

    } catch (recoveryError) {
        logger.error('Error recovery attempt failed', recoveryError, {
            originalErrorType: errorType,
            consecutiveErrors: errorRecovery.consecutiveErrors
        });
        return false;
    }
}

/**
 * Implement graceful shutdown handling
 * @param {Client} client - Discord client instance
 */
function setupGracefulShutdown(client) {
    const shutdown = async (signal, shouldExit = true) => {
        logger.info(`Received ${signal}, initiating graceful shutdown...`);

        try {
            // Destroy the Discord client connection
            if (client && client.destroy) {
                client.destroy();
                logger.info('Discord client connection closed');
            }

            logger.info('Graceful shutdown completed');
            if (shouldExit) {
                process.exit(0);
            }
        } catch (error) {
            logger.error('Error during graceful shutdown', error);
            if (shouldExit) {
                process.exit(1);
            }
        }
    };

    // Handle various termination signals
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    // Enhanced uncaught exception handling
    process.on('uncaughtException', async (error) => {
        logger.error('Uncaught exception detected', error, {
            stack: error.stack,
            consecutiveErrors: errorRecovery.consecutiveErrors,
            isInRecoveryMode: errorRecovery.isInRecoveryMode
        });

        // Attempt recovery for certain types of errors
        if (error.code === 'ECONNRESET' || error.code === 'ENOTFOUND') {
            const recovered = await attemptErrorRecovery(client, 'discord_connection');
            if (recovered) {
                logger.info('Successfully recovered from uncaught exception');
                return;
            }
        }

        // If recovery fails or isn't applicable, shutdown
        await shutdown('uncaughtException');
    });

    // Enhanced unhandled promise rejection handling
    process.on('unhandledRejection', async (reason, promise) => {
        const error = reason instanceof Error ? reason : new Error(String(reason));

        logger.error('Unhandled promise rejection detected', error, {
            reason: error.message,
            stack: error.stack,
            promiseString: promise.toString(),
            consecutiveErrors: errorRecovery.consecutiveErrors,
            isInRecoveryMode: errorRecovery.isInRecoveryMode
        });

        // Attempt recovery for Discord-related promise rejections
        if (error.code === 'TOKEN_INVALID' || error.code === 'DISALLOWED_INTENTS' ||
            error.message.includes('Discord') || error.message.includes('WebSocket')) {
            const recovered = await attemptErrorRecovery(client, 'discord_connection');
            if (recovered) {
                logger.info('Successfully recovered from unhandled promise rejection');
                return;
            }
        }

        // For API-related errors, log but don't shutdown
        if (error.message.includes('API') || error.message.includes('rate limit') ||
            error.message.includes('timeout')) {
            logger.warn('API-related unhandled rejection, continuing operation', {
                error: error.message,
                consecutiveErrors: errorRecovery.consecutiveErrors
            });

            // Increment error counter but don't shutdown
            shouldAttemptRecovery();
            return;
        }

        // For other critical errors, shutdown
        await shutdown('unhandledRejection');
    });

    // Handle process warnings
    process.on('warning', (warning) => {
        logger.warn('Process warning detected', {
            name: warning.name,
            message: warning.message,
            stack: warning.stack
        });
    });

    // Handle memory warnings
    process.on('exit', (code) => {
        logger.info('Process exiting', { exitCode: code });
    });
}

/**
 * Set up periodic performance metrics logging
 */
function setupPerformanceMonitoring() {
    // Log performance metrics every 30 minutes
    const metricsInterval = setInterval(() => {
        logger.logPerformanceMetrics();
    }, 30 * 60 * 1000); // 30 minutes

    // Log basic metrics every 5 minutes for more frequent monitoring
    const basicMetricsInterval = setInterval(() => {
        const metrics = logger.getMetrics();
        const totalCommands = Object.values(metrics.commandUsage)
            .reduce((sum, stats) => sum + stats.totalUses, 0);

        if (totalCommands > 0) {
            logger.info('Basic metrics update', {
                totalCommands,
                totalApiCalls: metrics.apiCalls.total,
                apiSuccessRate: (metrics.apiCalls.successful / Math.max(metrics.apiCalls.total, 1) * 100).toFixed(2) + '%',
                timestamp: new Date().toISOString()
            });
        }
    }, 5 * 60 * 1000); // 5 minutes

    // Clear intervals on shutdown
    process.on('SIGINT', () => {
        clearInterval(metricsInterval);
        clearInterval(basicMetricsInterval);
    });

    process.on('SIGTERM', () => {
        clearInterval(metricsInterval);
        clearInterval(basicMetricsInterval);
    });

    logger.info('Performance monitoring initialized', {
        fullMetricsInterval: '30 minutes',
        basicMetricsInterval: '5 minutes'
    });
}

/**
 * Main bot initialization function
 */
async function initializeBot() {
    try {
        logger.info('Starting bot initialization...');

        // Load and validate configuration
        const config = loadConfig();
        if (!config) {
            logger.error('Failed to load configuration, exiting...');
            process.exit(1);
        }

        // Create Discord client with proper intents
        const client = createDiscordClient();

        // Register command handlers
        registerCommandHandlers(client);

        // Set up event handlers
        setupEventHandlers(client);

        // Set up graceful shutdown handling
        setupGracefulShutdown(client);

        // Set up performance monitoring
        setupPerformanceMonitoring();

        // Initialize LLM client
        logger.info('Initializing LLM client...');
        const { llmClient } = await import('./services/llmClient.js');
        const llmInitialized = llmClient.initialize();
        if (!llmInitialized) {
            logger.error('Failed to initialize LLM client, exiting...');
            process.exit(1);
        }
        logger.info('LLM client initialized successfully');

        // Login to Discord
        logger.info('Attempting to login to Discord...');
        await client.login(config.DISCORD_TOKEN);

    } catch (error) {
        logger.error('Failed to initialize bot', error);
        process.exit(1);
    }
}

// Start the bot
initializeBot();