import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SlashCommandBuilder } from 'discord.js';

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
vi.mock('../../src/utils/config.js', () => ({
    config: {
        DISCORD_TOKEN: 'test_discord_token',
        CLIENT_ID: 'test_client_id',
        GEMINI_API_KEY: 'test_gemini_api_key_123456789'
    }
}));

// Mock the Google Generative AI SDK
const mockGenerateContent = vi.fn();
const mockGetGenerativeModel = vi.fn(() => ({
    generateContent: mockGenerateContent
}));

vi.mock('@google/generative-ai', () => ({
    GoogleGenerativeAI: vi.fn(() => ({
        getGenerativeModel: mockGetGenerativeModel
    }))
}));

// Mock the LLM client to be initialized
vi.mock('../../src/services/llmClient.js', () => {
    const mockClient = {
        isInitialized: true,
        isReady: vi.fn(() => true),
        initialize: vi.fn(() => true),
        validateApiKey: vi.fn(() => true),
        generateResponse: vi.fn(),
        getUserFriendlyErrorMessage: vi.fn((error) => {
            const errorMessage = error.message?.toLowerCase() || '';
            if (errorMessage.includes('quota')) return 'API limit reached, try again later.';
            if (errorMessage.includes('api key')) return 'Service temporarily unavailable, please try again later.';
            if (errorMessage.includes('timeout')) return 'Request timed out, please try again.';
            return 'An unexpected error occurred, please try again.';
        })
    };
    
    return {
        llmClient: mockClient,
        LLMClient: vi.fn(() => mockClient)
    };
});

describe('Command Flow Integration Tests', () => {
    let yapCommand;
    let mockInteraction;

    beforeEach(async () => {
        vi.clearAllMocks();
        vi.resetModules();
        
        // Import the yap command
        const { default: yapCommandModule } = await import('../../src/commands/yap.js');
        yapCommand = yapCommandModule;

        // Get the mocked LLM client
        const { llmClient } = await import('../../src/services/llmClient.js');
        
        // Reset the mock and set default behavior
        llmClient.generateResponse.mockReset();
        llmClient.generateResponse.mockResolvedValue('Default AI response');

        // Create a mock interaction
        mockInteraction = {
            targetMessage: null,
            options: {
                getString: vi.fn()
            },
            deferReply: vi.fn().mockResolvedValue(),
            editReply: vi.fn().mockResolvedValue(),
            reply: vi.fn().mockResolvedValue(),
            user: {
                id: 'user123',
                username: 'testuser'
            },
            channelId: 'channel456',
            guildId: 'guild789'
        };
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('Command Structure', () => {
        it('should have correct command structure', () => {
            expect(yapCommand.data).toBeInstanceOf(SlashCommandBuilder);
            expect(yapCommand.data.name).toBe('yap');
            expect(yapCommand.data.description).toBe('Generate an AI response to a message or your input');
            expect(typeof yapCommand.execute).toBe('function');
        });

        it('should have optional text parameter', () => {
            const commandData = yapCommand.data.toJSON();
            expect(commandData.options).toBeDefined();
            expect(commandData.options).toHaveLength(1);
            expect(commandData.options[0].name).toBe('text');
            expect(commandData.options[0].required).toBe(false);
        });
    });

    describe('Reply Context Flow', () => {
        it('should handle reply to message successfully', async () => {
            // Setup: Reply to a message
            mockInteraction.targetMessage = {
                id: 'message123',
                content: 'Hello, how are you?',
                author: {
                    username: 'originaluser',
                    id: 'user456',
                    bot: false
                },
                createdAt: new Date(),
                channelId: 'channel456'
            };
            mockInteraction.options.getString.mockReturnValue(null);

            // Mock successful API response
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('I am doing well, thank you for asking!');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify the flow
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(llmClient.generateResponse).toHaveBeenCalledWith(
                expect.stringContaining('Hello, how are you?')
            );
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'I am doing well, thank you for asking!'
            });
        });

        it('should handle reply with additional user text', async () => {
            // Setup: Reply to a message with additional text
            mockInteraction.targetMessage = {
                id: 'message123',
                content: 'Original message',
                author: {
                    username: 'originaluser',
                    id: 'user456',
                    bot: false
                },
                createdAt: new Date(),
                channelId: 'channel456'
            };
            mockInteraction.options.getString.mockReturnValue('Additional context');

            // Mock successful API response
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('Response with additional context');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify the flow
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(llmClient.generateResponse).toHaveBeenCalledWith(
                expect.stringContaining('Original message')
            );
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Response with additional context'
            });
        });
    });

    describe('Standalone Usage Flow', () => {
        it('should handle standalone usage with user input', async () => {
            // Setup: No target message, but user provides text
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('What is the weather like?');

            // Mock successful API response
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('I cannot check the weather, but you can use a weather app!');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify the flow
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(llmClient.generateResponse).toHaveBeenCalledWith('What is the weather like?');
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'I cannot check the weather, but you can use a weather app!'
            });
        });
    });

    describe('Error Handling Flow', () => {
        it('should handle invalid usage (no target message or input)', async () => {
            // Setup: No target message and no user input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue(null);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Please reply to a message or include text with your command.'
            });
            
            const { llmClient } = await import('../../src/services/llmClient.js');
            expect(llmClient.generateResponse).not.toHaveBeenCalled();
        });

        it('should handle API rate limit errors', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock rate limit error
            const rateLimitError = new Error('quota exceeded');
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockRejectedValue(rateLimitError);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'API limit reached, try again later.'
            });
        });

        it('should handle API authentication errors', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock authentication error
            const authError = new Error('api key invalid');
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockRejectedValue(authError);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Service temporarily unavailable, please try again later.'
            });
        });

        it('should handle API timeout errors', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock timeout error
            const timeoutError = new Error('timeout occurred');
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockRejectedValue(timeoutError);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify timeout handling
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Request timed out, please try again.'
            });
        });

        it('should handle generic API errors', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock generic error
            const genericError = new Error('Unknown API error');
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockRejectedValue(genericError);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'An unexpected error occurred while processing your request.'
            });
        });

        it('should handle target message access errors', async () => {
            // Setup: Target message that becomes inaccessible
            mockInteraction.targetMessage = {
                id: 'message123',
                content: 'Test message',
                author: {
                    username: 'testuser',
                    id: 'user456',
                    bot: false
                },
                createdAt: new Date(),
                channelId: 'channel456'
            };
            mockInteraction.options.getString.mockReturnValue(null);

            // Mock getTargetMessage to return null (simulating inaccessible message)
            const messageServiceModule = await import('../../src/services/messageService.js');
            vi.spyOn(messageServiceModule, 'validateMessageContext').mockResolvedValueOnce({
                isValid: false,
                error: 'Cannot access the target message. It may have been deleted or you may not have permission to view it.'
            });

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling for inaccessible message
            expect(mockInteraction.deferReply).toHaveBeenCalledWith();
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: expect.stringContaining('Cannot access the target message')
            });
            
            const { llmClient } = await import('../../src/services/llmClient.js');
            expect(llmClient.generateResponse).not.toHaveBeenCalled();
        });
    });

    describe('Response Processing', () => {
        it('should trim whitespace from API responses', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock API response with extra whitespace
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('  \n  Response with whitespace  \n  ');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify whitespace is trimmed
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Response with whitespace'
            });
        });

        it('should handle empty API responses', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock empty API response
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify error handling for empty response
            expect(mockInteraction.editReply).toHaveBeenCalledWith({
                content: 'Unable to generate response.'
            });
        });
    });

    describe('Logging Integration', () => {
        it('should log command usage statistics', async () => {
            // Setup: Valid input
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue('Test input');

            // Mock successful API response
            const { llmClient } = await import('../../src/services/llmClient.js');
            llmClient.generateResponse.mockResolvedValue('Test response');

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify logging
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.logCommandUsage).toHaveBeenCalledWith(
                'yap',
                'user123',
                'guild789',
                expect.any(Number),
                true
            );
        });

        it('should log failed command usage', async () => {
            // Setup: Invalid usage
            mockInteraction.targetMessage = null;
            mockInteraction.options.getString.mockReturnValue(null);

            // Execute the command
            await yapCommand.execute(mockInteraction);

            // Verify logging
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.logCommandUsage).toHaveBeenCalledWith(
                'yap',
                'user123',
                'guild789',
                expect.any(Number),
                false
            );
        });
    });
});