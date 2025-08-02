import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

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

describe('Error Handling Integration Tests', () => {
    let llmClient;
    let messageService;
    let promptBuilder;

    beforeEach(async () => {
        vi.clearAllMocks();
        
        // Import modules
        const llmModule = await import('../../src/services/llmClient.js');
        const messageModule = await import('../../src/services/messageService.js');
        const promptModule = await import('../../src/services/promptBuilder.js');
        
        llmClient = llmModule.llmClient;
        messageService = messageModule;
        promptBuilder = promptModule;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('LLM Client Error Scenarios', () => {
        it('should handle initialization failure gracefully', async () => {
            // Create a new client instance
            const { LLMClient } = await import('../../src/services/llmClient.js');
            const testClient = new LLMClient();
            
            // Mock validateApiKey to fail
            vi.spyOn(testClient, 'validateApiKey').mockReturnValue(false);
            
            // Initialize should fail
            const initResult = testClient.initialize();
            expect(initResult).toBe(false);
            expect(testClient.isReady()).toBe(false);
            
            // Attempting to generate response should throw
            await expect(testClient.generateResponse('test prompt'))
                .rejects.toThrow('LLM client is not initialized');
        });

        it('should handle API key validation errors', async () => {
            // Test various invalid API key scenarios
            const { LLMClient } = await import('../../src/services/llmClient.js');
            
            const testCases = [
                { key: null, description: 'null API key' },
                { key: '', description: 'empty API key' },
                { key: 'short', description: 'short API key' },
                { key: 'your_gemini_api_key_here', description: 'placeholder API key' }
            ];
            
            for (const testCase of testCases) {
                // Mock config for this test case
                vi.doMock('../../src/utils/config.js', () => ({
                    config: {
                        GEMINI_API_KEY: testCase.key
                    }
                }));
                
                vi.resetModules();
                const { LLMClient: FreshLLMClient } = await import('../../src/services/llmClient.js');
                const client = new FreshLLMClient();
                
                const isValid = client.validateApiKey();
                expect(isValid).toBe(false);
            }
        });

        it('should categorize different API error types correctly', async () => {
            const { LLMClient } = await import('../../src/services/llmClient.js');
            const client = new LLMClient();
            
            const errorTestCases = [
                { 
                    error: new Error('quota exceeded'), 
                    expectedType: 'RateLimitError',
                    expectedMessage: 'API limit reached, try again later.'
                },
                { 
                    error: new Error('api key invalid'), 
                    expectedType: 'AuthenticationError',
                    expectedMessage: 'Service temporarily unavailable, please try again later.'
                },
                { 
                    error: new Error('content blocked for safety'), 
                    expectedType: 'ContentPolicyError',
                    expectedMessage: 'Unable to generate response due to content policy.'
                },
                { 
                    error: new Error('network timeout'), 
                    expectedType: 'LLMError',
                    expectedMessage: 'Network error occurred, please try again.'
                },
                { 
                    error: new Error('500 internal server error'), 
                    expectedType: 'LLMError',
                    expectedMessage: 'Server error occurred, please try again later.'
                }
            ];
            
            for (const testCase of errorTestCases) {
                const handledError = client.handleApiError(testCase.error);
                expect(handledError.constructor.name).toBe(testCase.expectedType);
                
                const userMessage = client.getUserFriendlyErrorMessage(handledError);
                expect(userMessage).toBe(testCase.expectedMessage);
            }
        });
    });

    describe('Message Service Error Scenarios', () => {
        it('should handle various invalid message contexts', async () => {
            const testCases = [
                {
                    description: 'no target message and no user input',
                    interaction: {
                        targetMessage: null,
                        options: { getString: vi.fn().mockReturnValue(null) }
                    },
                    expectedError: 'Please reply to a message or include text with your command.'
                },
                {
                    description: 'target message with no content',
                    interaction: {
                        targetMessage: {
                            id: 'message123',
                            content: '',
                            author: { username: 'test', id: 'user123', bot: false },
                            createdAt: new Date(),
                            channelId: 'channel456',
                            embeds: [],
                            attachments: new Map()
                        },
                        options: { getString: vi.fn().mockReturnValue(null) }
                    },
                    expectedError: 'Message has no text content, embeds, or attachments'
                }
            ];
            
            for (const testCase of testCases) {
                const result = await messageService.validateMessageContext(testCase.interaction);
                expect(result.isValid).toBe(false);
                expect(result.error).toBe(testCase.expectedError);
            }
        });

        it('should handle message extraction errors', () => {
            const testCases = [
                {
                    description: 'null message',
                    message: null,
                    expectedError: 'Message is null or undefined'
                },
                {
                    description: 'message with extraction error',
                    message: {
                        get content() {
                            throw new Error('Content access error');
                        }
                    },
                    expectedError: 'Content access error'
                }
            ];
            
            for (const testCase of testCases) {
                const result = messageService.extractMessageContent(testCase.message);
                expect(result.isValid).toBe(false);
                expect(result.error).toBe(testCase.expectedError);
            }
        });

        it('should handle Discord API error codes correctly', () => {
            const mockInteraction = {
                id: 'interaction123',
                user: { id: 'user123' },
                channelId: 'channel456'
            };
            
            const errorTestCases = [
                {
                    error: { code: 10008, message: 'Unknown Message' },
                    expectedMessage: 'The message you replied to has been deleted.'
                },
                {
                    error: { code: 50001, message: 'Missing Access' },
                    expectedMessage: 'You do not have permission to access that message.'
                },
                {
                    error: { code: 50013, message: 'Missing Permissions' },
                    expectedMessage: 'I do not have permission to access that message.'
                },
                {
                    error: { code: 99999, message: 'Unknown error' },
                    expectedMessage: 'Cannot access the target message.'
                }
            ];
            
            for (const testCase of errorTestCases) {
                const result = messageService.handleInaccessibleMessage(mockInteraction, testCase.error);
                expect(result.handled).toBe(true);
                expect(result.userMessage).toBe(testCase.expectedMessage);
                expect(result.shouldRetry).toBe(false);
            }
        });
    });

    describe('Prompt Builder Error Scenarios', () => {
        it('should handle invalid input sanitization', () => {
            const testCases = [
                { input: null, expectedError: 'Input is empty or not a string' },
                { input: undefined, expectedError: 'Input is empty or not a string' },
                { input: 123, expectedError: 'Input is empty or not a string' },
                { input: '', expectedError: 'Input is empty after trimming' },
                { input: '   ', expectedError: 'Input is empty after trimming' }
            ];
            
            for (const testCase of testCases) {
                const result = promptBuilder.sanitizeInput(testCase.input);
                expect(result.isValid).toBe(false);
                expect(result.error).toBe(testCase.expectedError);
            }
        });

        it('should handle invalid prompt building contexts', () => {
            const testCases = [
                {
                    description: 'null context',
                    context: null,
                    expectedError: 'Invalid context provided for prompt building'
                },
                {
                    description: 'invalid context',
                    context: { isValid: false },
                    expectedError: 'Invalid context provided for prompt building'
                },
                {
                    description: 'context with no content or input',
                    context: {
                        isValid: true,
                        targetContent: null,
                        userInput: null
                    },
                    expectedError: 'Context has no target content or user input'
                }
            ];
            
            for (const testCase of testCases) {
                expect(() => promptBuilder.buildPrompt(testCase.context))
                    .toThrow(testCase.expectedError);
            }
        });

        it('should handle invalid target content for reply prompts', () => {
            const testCases = [
                {
                    description: 'null target content',
                    targetContent: null,
                    expectedError: 'Invalid target content provided'
                },
                {
                    description: 'invalid target content',
                    targetContent: { isValid: false },
                    expectedError: 'Invalid target content provided'
                },
                {
                    description: 'target content with unsanitizable content',
                    targetContent: {
                        content: '',
                        author: { username: 'test' },
                        isValid: true
                    },
                    expectedError: 'Cannot sanitize target content'
                }
            ];
            
            for (const testCase of testCases) {
                expect(() => promptBuilder.buildReplyPrompt(testCase.targetContent))
                    .toThrow(testCase.expectedError);
            }
        });

        it('should validate prompt structure correctly', () => {
            const testCases = [
                {
                    description: 'null structure',
                    structure: null,
                    expectedErrors: ['Prompt structure is null or undefined']
                },
                {
                    description: 'missing system instruction',
                    structure: { userPrompt: 'test' },
                    expectedErrors: ['System instruction is missing or not a string']
                },
                {
                    description: 'missing user prompt',
                    structure: { systemInstruction: 'test' },
                    expectedErrors: ['User prompt is missing or not a string']
                },
                {
                    description: 'empty system instruction',
                    structure: { systemInstruction: '   ', userPrompt: 'test' },
                    expectedErrors: ['System instruction is empty']
                },
                {
                    description: 'empty user prompt',
                    structure: { systemInstruction: 'test', userPrompt: '   ' },
                    expectedErrors: ['User prompt is empty']
                }
            ];
            
            for (const testCase of testCases) {
                const result = promptBuilder.validatePromptStructure(testCase.structure);
                expect(result.isValid).toBe(false);
                expect(result.errors).toEqual(expect.arrayContaining(testCase.expectedErrors));
            }
        });
    });

    describe('End-to-End Error Recovery', () => {
        it('should recover gracefully from cascading errors', async () => {
            // Simulate a scenario where multiple components fail
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    content: 'Test message',
                    author: { username: 'test', id: 'user123', bot: false },
                    createdAt: new Date(),
                    channelId: 'channel456'
                },
                options: { getString: vi.fn().mockReturnValue(null) },
                deferReply: vi.fn().mockRejectedValue(new Error('Discord API error')),
                reply: vi.fn().mockResolvedValue(),
                user: { id: 'user123' },
                channelId: 'channel456',
                guildId: 'guild789'
            };
            
            // Import and execute the command
            const { default: yapCommand } = await import('../../src/commands/yap.js');
            
            // Should not throw, but handle the error gracefully
            await expect(yapCommand.execute(mockInteraction)).resolves.not.toThrow();
            
            // Should attempt to use reply as fallback
            expect(mockInteraction.reply).toHaveBeenCalledWith({
                content: expect.stringContaining('error'),
                ephemeral: true
            });
        });

        it('should handle complete Discord API failure', async () => {
            const mockInteraction = {
                targetMessage: null,
                options: { getString: vi.fn().mockReturnValue('test input') },
                deferReply: vi.fn().mockRejectedValue(new Error('Discord API down')),
                reply: vi.fn().mockRejectedValue(new Error('Discord API down')),
                editReply: vi.fn().mockRejectedValue(new Error('Discord API down')),
                user: { id: 'user123' },
                channelId: 'channel456',
                guildId: 'guild789'
            };
            
            const { default: yapCommand } = await import('../../src/commands/yap.js');
            
            // Should not throw even when all Discord API calls fail
            await expect(yapCommand.execute(mockInteraction)).resolves.not.toThrow();
            
            // Should log the error
            const { logger } = await import('../../src/utils/logger.js');
            expect(logger.error).toHaveBeenCalled();
        });
    });
});