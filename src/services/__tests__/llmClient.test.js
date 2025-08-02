import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    LLMClient,
    LLMError,
    RateLimitError,
    TimeoutError,
    AuthenticationError,
    ContentPolicyError
} from '../llmClient.js';

// Mock the dependencies
vi.mock('@google/generative-ai', () => ({
    GoogleGenerativeAI: vi.fn()
}));

vi.mock('../utils/config.js', () => ({
    config: {
        GEMINI_API_KEY: 'valid-api-key-12345'
    }
}));

vi.mock('../utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn()
    }
}));

describe('LLMClient', () => {
    let llmClient;
    let mockModel;
    let mockGenAI;

    beforeEach(async () => {
        // Reset all mocks
        vi.clearAllMocks();

        // Setup mocks
        mockModel = {
            generateContent: vi.fn()
        };
        mockGenAI = {
            getGenerativeModel: vi.fn().mockReturnValue(mockModel)
        };

        const { GoogleGenerativeAI } = await import('@google/generative-ai');
        GoogleGenerativeAI.mockImplementation(() => mockGenAI);

        llmClient = new LLMClient();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('validateApiKey', () => {
        it('should return true for valid API key', () => {
            expect(llmClient.validateApiKey()).toBe(true);
        });
    });

    describe('initialize', () => {
        it('should initialize successfully with valid API key', () => {
            const result = llmClient.initialize();
            expect(result).toBe(true);
            expect(llmClient.isReady()).toBe(true);
        });

        it('should fail to initialize with invalid API key', () => {
            // Create a new client instance that will use the mocked config
            const testClient = new LLMClient();
            // Mock the validateApiKey method to return false
            vi.spyOn(testClient, 'validateApiKey').mockReturnValue(false);
            const result = testClient.initialize();
            expect(result).toBe(false);
            expect(testClient.isReady()).toBe(false);
        });
    });

    describe('generateResponse', () => {
        beforeEach(() => {
            llmClient.initialize();
        });

        it('should generate response successfully', async () => {
            const mockResponse = {
                response: Promise.resolve({
                    text: () => 'Generated response'
                })
            };
            mockModel.generateContent.mockResolvedValue(mockResponse);

            const result = await llmClient.generateResponse('test prompt');
            expect(result).toBe('Generated response');
        });

        it('should throw error if not initialized', async () => {
            const uninitializedClient = new LLMClient();
            await expect(uninitializedClient.generateResponse('test'))
                .rejects.toThrow(LLMError);
        });

        it('should throw error for empty prompt', async () => {
            await expect(llmClient.generateResponse(''))
                .rejects.toThrow(LLMError);
        });

        it('should throw error for non-string prompt', async () => {
            await expect(llmClient.generateResponse(null))
                .rejects.toThrow(LLMError);
        });

        it('should handle timeout', async () => {
            mockModel.generateContent.mockImplementation(() =>
                new Promise(resolve => setTimeout(resolve, 20000))
            );

            await expect(llmClient.generateResponse('test', 100))
                .rejects.toThrow(TimeoutError);
        });

        it('should throw error for empty response', async () => {
            const mockResponse = {
                response: Promise.resolve({
                    text: () => ''
                })
            };
            mockModel.generateContent.mockResolvedValue(mockResponse);

            await expect(llmClient.generateResponse('test'))
                .rejects.toThrow(LLMError);
        });
    });

    describe('handleApiError', () => {
        beforeEach(() => {
            llmClient.initialize();
        });

        it('should handle rate limit errors', () => {
            const error = new Error('quota exceeded');
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(RateLimitError);
        });

        it('should handle authentication errors', () => {
            const error = new Error('invalid api key');
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(AuthenticationError);
        });

        it('should handle content policy errors', () => {
            const error = new Error('content blocked for safety');
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(ContentPolicyError);
        });

        it('should handle network errors', () => {
            const error = new Error('network connection failed');
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(LLMError);
            expect(result.type).toBe('NETWORK');
        });

        it('should handle server errors', () => {
            const error = { status: 500, message: 'internal server error' };
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(LLMError);
            expect(result.type).toBe('SERVER');
        });

        it('should handle generic errors', () => {
            const error = new Error('unknown error');
            const result = llmClient.handleApiError(error);
            expect(result).toBeInstanceOf(LLMError);
            expect(result.type).toBe('GENERIC');
        });

        it('should return LLMError as-is', () => {
            const error = new RateLimitError();
            const result = llmClient.handleApiError(error);
            expect(result).toBe(error);
        });
    });

    describe('getUserFriendlyErrorMessage', () => {
        beforeEach(() => {
            llmClient.initialize();
        });

        it('should return rate limit message', () => {
            const error = new RateLimitError();
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('API limit reached, try again later.');
        });

        it('should return timeout message', () => {
            const error = new TimeoutError();
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Request timed out, please try again.');
        });

        it('should return authentication message', () => {
            const error = new AuthenticationError();
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Service temporarily unavailable, please try again later.');
        });

        it('should return content policy message', () => {
            const error = new ContentPolicyError();
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Unable to generate response due to content policy.');
        });

        it('should return network error message', () => {
            const error = new LLMError('Network error', 'NETWORK');
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('Network error occurred, please try again.');
        });

        it('should return generic message for unknown errors', () => {
            const error = new Error('unknown');
            const message = llmClient.getUserFriendlyErrorMessage(error);
            expect(message).toBe('An unexpected error occurred, please try again.');
        });
    });
});