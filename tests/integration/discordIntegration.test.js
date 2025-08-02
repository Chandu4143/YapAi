import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Client, GatewayIntentBits, Events } from 'discord.js';

// Mock the logger
vi.mock('../../src/utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
        logCommandUsage: vi.fn(),
        logApiCall: vi.fn()
    }
}));

// Mock the config
const mockLoadConfig = vi.fn(() => ({
    DISCORD_TOKEN: 'test_discord_token',
    CLIENT_ID: 'test_client_id',
    GEMINI_API_KEY: 'test_gemini_api_key_123456789'
}));

vi.mock('../../src/utils/config.js', () => ({
    config: {
        DISCORD_TOKEN: 'test_discord_token',
        CLIENT_ID: 'test_client_id',
        GEMINI_API_KEY: 'test_gemini_api_key_123456789'
    },
    loadConfig: mockLoadConfig
}));

// Mock Discord.js Client
const mockClient = {
    commands: new Map(),
    once: vi.fn(),
    on: vi.fn(),
    login: vi.fn().mockResolvedValue('test_token'),
    user: {
        tag: 'TestBot#1234',
        id: 'bot123'
    },
    destroy: vi.fn().mockResolvedValue()
};

vi.mock('discord.js', async () => {
    const actual = await vi.importActual('discord.js');
    return {
        ...actual,
        Client: vi.fn(() => mockClient),
        Collection: actual.Collection
    };
});

describe('Discord Integration Tests', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockClient.commands.clear();
        mockLoadConfig.mockReturnValue({
            DISCORD_TOKEN: 'test_discord_token',
            CLIENT_ID: 'test_client_id',
            GEMINI_API_KEY: 'test_gemini_api_key_123456789'
        });
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.resetModules();
    });

    describe('Bot Initialization', () => {
        it('should initialize Discord client with correct intents', async () => {
            // Import the main bot file
            await import('../../src/index.js');
            
            // Verify Client was created with correct intents
            expect(Client).toHaveBeenCalledWith({
                intents: [
                    GatewayIntentBits.Guilds,
                    GatewayIntentBits.GuildMessages,
                    GatewayIntentBits.MessageContent
                ]
            });
        });

        it('should register ready event handler', async () => {
            await import('../../src/index.js');
            
            // Verify ready event handler was registered
            expect(mockClient.once).toHaveBeenCalledWith(
                Events.ClientReady,
                expect.any(Function)
            );
        });

        it('should register interaction event handler', async () => {
            await import('../../src/index.js');
            
            // Verify interaction event handler was registered
            expect(mockClient.on).toHaveBeenCalledWith(
                Events.InteractionCreate,
                expect.any(Function)
            );
        });

        it('should attempt to login with Discord token', async () => {
            await import('../../src/index.js');
            
            // Verify login was called with token
            expect(mockClient.login).toHaveBeenCalledWith('test_discord_token');
        });
    });

    describe('Command Registration', () => {
        it('should load and register yap command', async () => {
            // Import the main bot file
            await import('../../src/index.js');
            
            // Simulate the ready event to trigger command loading
            const readyHandler = mockClient.once.mock.calls.find(
                call => call[0] === Events.ClientReady
            )[1];
            
            await readyHandler(mockClient);
            
            // Verify yap command was registered
            expect(mockClient.commands.has('yap')).toBe(true);
            
            const yapCommand = mockClient.commands.get('yap');
            expect(yapCommand).toBeDefined();
            expect(yapCommand.data.name).toBe('yap');
            expect(typeof yapCommand.execute).toBe('function');
        });

        it('should handle command loading errors gracefully', async () => {
            // Mock fs.readdirSync to throw an error
            vi.doMock('fs', () => ({
                readdirSync: vi.fn(() => {
                    throw new Error('Cannot read commands directory');
                })
            }));
            
            // Import should not throw
            await expect(import('../../src/index.js')).resolves.not.toThrow();
            
            // Error should be logged
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalled();
        });
    });

    describe('Interaction Handling', () => {
        it('should handle slash command interactions', async () => {
            await import('../../src/index.js');
            
            // Get the interaction handler
            const interactionHandler = mockClient.on.mock.calls.find(
                call => call[0] === Events.InteractionCreate
            )[1];
            
            // Create a mock interaction
            const mockInteraction = {
                isChatInputCommand: vi.fn().mockReturnValue(true),
                commandName: 'yap',
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue('test input')
                },
                deferReply: vi.fn().mockResolvedValue(),
                editReply: vi.fn().mockResolvedValue(),
                reply: vi.fn().mockResolvedValue(),
                user: { id: 'user123', username: 'testuser' },
                channelId: 'channel456',
                guildId: 'guild789'
            };
            
            // Mock the command in the client
            const mockYapCommand = {
                execute: vi.fn().mockResolvedValue()
            };
            mockClient.commands.set('yap', mockYapCommand);
            
            // Execute the interaction handler
            await interactionHandler(mockInteraction);
            
            // Verify command was executed
            expect(mockYapCommand.execute).toHaveBeenCalledWith(mockInteraction);
        });

        it('should handle unknown commands gracefully', async () => {
            await import('../../src/index.js');
            
            const interactionHandler = mockClient.on.mock.calls.find(
                call => call[0] === Events.InteractionCreate
            )[1];
            
            const mockInteraction = {
                isChatInputCommand: vi.fn().mockReturnValue(true),
                commandName: 'unknown_command',
                reply: vi.fn().mockResolvedValue()
            };
            
            // Execute the interaction handler
            await interactionHandler(mockInteraction);
            
            // Should handle gracefully without throwing
            expect(mockInteraction.reply).toHaveBeenCalledWith({
                content: 'Command not found.',
                ephemeral: true
            });
        });

        it('should ignore non-command interactions', async () => {
            await import('../../src/index.js');
            
            const interactionHandler = mockClient.on.mock.calls.find(
                call => call[0] === Events.InteractionCreate
            )[1];
            
            const mockInteraction = {
                isChatInputCommand: vi.fn().mockReturnValue(false)
            };
            
            // Execute the interaction handler
            await interactionHandler(mockInteraction);
            
            // Should not process non-command interactions
            expect(mockClient.commands.get).not.toHaveBeenCalled();
        });

        it('should handle command execution errors', async () => {
            await import('../../src/index.js');
            
            const interactionHandler = mockClient.on.mock.calls.find(
                call => call[0] === Events.InteractionCreate
            )[1];
            
            const mockInteraction = {
                isChatInputCommand: vi.fn().mockReturnValue(true),
                commandName: 'yap',
                reply: vi.fn().mockResolvedValue()
            };
            
            // Mock command that throws an error
            const mockYapCommand = {
                execute: vi.fn().mockRejectedValue(new Error('Command execution failed'))
            };
            mockClient.commands.set('yap', mockYapCommand);
            
            // Execute the interaction handler
            await interactionHandler(mockInteraction);
            
            // Should handle error gracefully
            expect(mockInteraction.reply).toHaveBeenCalledWith({
                content: 'There was an error while executing this command!',
                ephemeral: true
            });
            
            // Should log the error
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalled();
        });
    });

    describe('Bot Lifecycle', () => {
        it('should handle ready event correctly', async () => {
            await import('../../src/index.js');
            
            const readyHandler = mockClient.once.mock.calls.find(
                call => call[0] === Events.ClientReady
            )[1];
            
            await readyHandler(mockClient);
            
            // Should log successful startup
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.info).toHaveBeenCalledWith(
                expect.stringContaining('Ready! Logged in as TestBot#1234')
            );
        });

        it('should handle graceful shutdown', async () => {
            // Mock process events
            const processListeners = {};
            vi.spyOn(process, 'on').mockImplementation((event, handler) => {
                processListeners[event] = handler;
            });
            
            await import('../../src/index.js');
            
            // Verify shutdown handlers were registered
            expect(process.on).toHaveBeenCalledWith('SIGINT', expect.any(Function));
            expect(process.on).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
            
            // Simulate shutdown signal
            if (processListeners.SIGINT) {
                await processListeners.SIGINT();
            }
            
            // Should destroy client
            expect(mockClient.destroy).toHaveBeenCalled();
            
            // Should log shutdown
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.info).toHaveBeenCalledWith('Bot is shutting down...');
        });

        it('should handle login failures', async () => {
            // Mock login to fail
            mockClient.login.mockRejectedValueOnce(new Error('Invalid token'));
            
            // Import should not throw
            await expect(import('../../src/index.js')).resolves.not.toThrow();
            
            // Should log the error
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalledWith(
                expect.stringContaining('Failed to login'),
                expect.any(Error)
            );
        });
    });

    describe('Configuration Integration', () => {
        it('should handle missing configuration gracefully', async () => {
            // Mock loadConfig to return null
            mockLoadConfig.mockReturnValueOnce(null);
            
            // Mock process.exit to prevent actual exit
            const mockExit = vi.spyOn(process, 'exit').mockImplementation(() => {});
            
            try {
                // Import should not throw but should exit
                await import('../../src/index.js');
                
                // Should log configuration error
                const { logger } = await import('../../src/utils/logger.js');
                expect(logger.error).toHaveBeenCalledWith(
                    expect.stringContaining('Failed to load configuration')
                );
                
                // Should attempt to exit
                expect(mockExit).toHaveBeenCalledWith(1);
                
            } finally {
                mockExit.mockRestore();
            }
        });

        it('should validate required configuration before starting', async () => {
            // Mock config with missing values
            vi.doMock('../../src/utils/config.js', () => ({
                loadConfig: vi.fn(() => ({
                    DISCORD_TOKEN: null,
                    CLIENT_ID: 'test_id',
                    GEMINI_API_KEY: 'test_key'
                }))
            }));
            
            vi.resetModules();
            
            await expect(import('../../src/index.js')).resolves.not.toThrow();
            
            // Should not attempt to login with invalid config
            expect(mockClient.login).not.toHaveBeenCalled();
        });
    });

    describe('Error Recovery', () => {
        it('should handle unhandled promise rejections', async () => {
            const unhandledRejectionListeners = [];
            vi.spyOn(process, 'on').mockImplementation((event, handler) => {
                if (event === 'unhandledRejection') {
                    unhandledRejectionListeners.push(handler);
                }
            });
            
            await import('../../src/index.js');
            
            // Verify unhandled rejection handler was registered
            expect(unhandledRejectionListeners.length).toBeGreaterThan(0);
            
            // Simulate unhandled rejection
            const testError = new Error('Unhandled promise rejection');
            unhandledRejectionListeners[0](testError, Promise.resolve());
            
            // Should log the error
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalledWith(
                expect.stringContaining('Unhandled promise rejection'),
                testError
            );
        });

        it('should handle uncaught exceptions', async () => {
            const uncaughtExceptionListeners = [];
            vi.spyOn(process, 'on').mockImplementation((event, handler) => {
                if (event === 'uncaughtException') {
                    uncaughtExceptionListeners.push(handler);
                }
            });
            
            await import('../../src/index.js');
            
            // Verify uncaught exception handler was registered
            expect(uncaughtExceptionListeners.length).toBeGreaterThan(0);
            
            // Simulate uncaught exception
            const testError = new Error('Uncaught exception');
            uncaughtExceptionListeners[0](testError);
            
            // Should log the error
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalledWith(
                expect.stringContaining('Uncaught exception'),
                testError
            );
        });
    });
});