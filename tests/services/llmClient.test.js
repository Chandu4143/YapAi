import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { 
    llmClient, 
    LLMClient,
    LLMError,
    RateLimitError,
    TimeoutError,
    AuthenticationError,
    ContentPolicyError
} from '../../src/services/llmClient.js';

// Mock the config and logger
vi.mock('../../src/utils/config.js', () => ({
    config: {
        GEMINI_API_KEY: 'test_api_key_123'
    }
}));

vi.mock('../../src/utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
        logApiCall: vi.fn()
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

describe('LLM Client', () => {
    let client;

    beforeEach(() => {
        client = new LLMClient();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('Initialization', () => {
        it('should initialize successfully with valid API key', () => {
            const result = client.initialize();
            expect(result).toBe(true);
            expect(client.isInitialized).toBe(true);
            expect(client.isReady()).toBe(true);
        });

        it('should fail initialization with invalid API key', () => {
            // Create a new client instance and mock its validateApiKey method
            const testClient = new LLMClient();
            vi.spyOn(testClient, 'validateApiKey').mockReturnValue(false);

            const result = testClient.initialize();
            expect(result).toBe(false);
            expect(testClient.isInitialized).toBe(false);
        });

        it('should fail initialization with missing API key', () => {
            // Create a new client instance and mock its validateApiKey method
            const testClient = new LLMClient();
            vi.spyOn(testClient, 'validateApiKey').mockReturnValue(false);

            const result = testClient.initialize();
            expect(result).toBe(false);
        });
    });

    describe('API Key Validation', () => {
        it('should validate correct API key', () => {
            const result = client.validateApiKey();
            expect(result).toBe(true);
        });

        it('should reject missing API key', async () => {
            // Mock the config module to return null API key
            vi.doMock('../../src/utils/config.js', () => ({
                config: {
                    GEMINI_API_KEY: null
                }
            }));

            // Re-import the module to get the mocked version
            vi.resetModules();
            const { LLMClient } = await import('../../src/services/llmClient.js');
            const testClient = new LLMClient();
            
            const result = testClient.validateApiKey();
            expect(result).toBe(false);
        });

        it('should reject short API key', async () => {
            vi.doMock('../../src/utils/config.js', () => ({
                config: {
                    GEMINI_API_KEY: 'short'
                }
            }));

            vi.resetModules();
            const { LLMClient } = await import('../../src/services/llmClient.js');
            const testClient = new LLMClient();
            
            const result = testClient.validateApiKey();
            expect(result).toBe(false);
        });

        it('should reject placeholder API keys', async () => {
            const placeholders = [
                'your_gemini_api_key_here',
                'placeholder',
                'change_me',
                'replace_me'
            ];

            for (const placeholder of placeholders) {
                vi.doMock('../../src/utils/config.js', () => ({
                    config: {
                        GEMINI_API_KEY: placeholder
                    }
                }));

                vi.resetModules();
                const { LLMClient } = await import('../../src/services/llmClient.js');
                const testClient = new LLMClient();
                
                const result = testClient.validateApiKey();
                expect(result).toBe(false);
            }
        });
    });

    describe('Response Generation', () => {
        beforeEach(() => {
            client.initialize();
        });

        it('should generate response successfully', async () => {
            const mockResponse = {
                response: {
                    text: () => 'Generated response text'
                }
            };
            mockGenerateContent.mockResolvedValue(mockResponse);

            const result = await client.generateResponse('Test prompt');
            expect(result).toBe('Generated response text');
            expect(mockGenerateContent).toHaveBeenCalledWith('Test prompt');
        });

        it('should throw error for uninitialized client', async () => {
            const uninitializedClient = new LLMClient();
            
            await expect(uninitializedClient.generateResponse('Test prompt'))
                .rejects.toThrow(LLMError);
        });

        it('should throw error for empty prompt', async () => {
            await expect(client.generateResponse(''))
                .rejects.toThrow(LLMError);
            
            await expect(client.generateResponse('   '))
                .rejects.toThrow(LLMError);
            
            await expect(client.generateResponse(null))
                .rejects.toThrow(LLMError);
        });

        it('should handle timeout correctly', async () => {
            mockGenerateContent.mockImplementation(() => 
                new Promise(resolve => setTimeout(resolve, 2000))
            );

            await expect(client.generateResponse('Test prompt', 1000))
                .rejects.toThrow(TimeoutError);
        });

        it('should handle empty API response', async () => {
            const mockResponse = {
                response: {
                    text: () => ''
                }
            };
            mockGenerateContent.mockResolvedValue(mockResponse);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(LLMError);
        });

        it('should trim response text', async () => {
            const mockResponse = {
                response: {
                    text: () => '  Generated response text  '
                }
            };
            mockGenerateContent.mockResolvedValue(mockResponse);

            const result = await client.generateResponse('Test prompt');
            expect(result).toBe('Generated response text');
        });
    });

    describe('Error Handling', () => {
        beforeEach(() => {
            client.initialize();
        });

        it('should handle rate limit errors', async () => {
            const rateLimitError = new Error('quota exceeded');
            mockGenerateContent.mockRejectedValue(rateLimitError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(RateLimitError);
        });

        it('should handle authentication errors', async () => {
            const authError = new Error('api key invalid');
            mockGenerateContent.mockRejectedValue(authError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(AuthenticationError);
        });

        it('should handle content policy errors', async () => {
            const policyError = new Error('content blocked for safety');
            mockGenerateContent.mockRejectedValue(policyError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(ContentPolicyError);
        });

        it('should handle network errors', async () => {
            const networkError = new Error('network timeout');
            mockGenerateContent.mockRejectedValue(networkError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(LLMError);
        });

        it('should handle server errors', async () => {
            const serverError = new Error('500 internal server error');
            mockGenerateContent.mockRejectedValue(serverError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(LLMError);
        });

        it('should handle generic errors', async () => {
            const genericError = new Error('unknown error');
            mockGenerateContent.mockRejectedValue(genericError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(LLMError);
        });

        it('should preserve already categorized errors', async () => {
            const customError = new RateLimitError('Custom rate limit message');
            mockGenerateContent.mockRejectedValue(customError);

            await expect(client.generateResponse('Test prompt'))
                .rejects.toThrow(RateLimitError);
        });
    });

    describe('User-Friendly Error Messages', () => {
        it('should return appropriate message for rate limit errors', () => {
            const error = new RateLimitError();
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('API limit reached, try again later.');
        });

        it('should return appropriate message for timeout errors', () => {
            const error = new TimeoutError();
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Request timed out, please try again.');
        });

        it('should return appropriate message for authentication errors', () => {
            const error = new AuthenticationError();
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Service temporarily unavailable, please try again later.');
        });

        it('should return appropriate message for content policy errors', () => {
            const error = new ContentPolicyError();
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Unable to generate response due to content policy.');
        });

        it('should return appropriate message for network errors', () => {
            const error = new LLMError('Network error', 'NETWORK');
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Network error occurred, please try again.');
        });

        it('should return generic message for unknown errors', () => {
            const error = new Error('Unknown error');
            const message = client.getUserFriendlyErrorMessage(error);
            expect(message).toBe('An unexpected error occurred, please try again.');
        });
    });

    describe('Singleton Instance', () => {
        it('should export a singleton instance', () => {
            expect(llmClient).toBeInstanceOf(LLMClient);
        });

        it('should maintain state across imports', () => {
            llmClient.initialize();
            expect(llmClient.isReady()).toBe(true);
        });
    });

    describe('Custom Error Classes', () => {
        it('should create LLMError with correct properties', () => {
            const error = new LLMError('Test message', 'TEST_TYPE');
            expect(error.message).toBe('Test message');
            expect(error.type).toBe('TEST_TYPE');
            expect(error.name).toBe('LLMError');
        });

        it('should create RateLimitError with correct properties', () => {
            const error = new RateLimitError();
            expect(error.type).toBe('RATE_LIMIT');
            expect(error.name).toBe('RateLimitError');
            expect(error.message).toBe('API limit reached, try again later.');
        });

        it('should create TimeoutError with correct properties', () => {
            const error = new TimeoutError();
            expect(error.type).toBe('TIMEOUT');
            expect(error.name).toBe('TimeoutError');
        });

        it('should create AuthenticationError with correct properties', () => {
            const error = new AuthenticationError();
            expect(error.type).toBe('AUTHENTICATION');
            expect(error.name).toBe('AuthenticationError');
        });

        it('should create ContentPolicyError with correct properties', () => {
            const error = new ContentPolicyError();
            expect(error.type).toBe('CONTENT_POLICY');
            expect(error.name).toBe('ContentPolicyError');
        });
    });
});