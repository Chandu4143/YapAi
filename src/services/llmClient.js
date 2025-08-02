import { GoogleGenerativeAI } from '@google/generative-ai';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

/**
 * Custom error classes for LLM API errors
 */
class LLMError extends Error {
    constructor(message, type = 'GENERIC', originalError = null) {
        super(message);
        this.name = 'LLMError';
        this.type = type;
        this.originalError = originalError;
    }
}

class RateLimitError extends LLMError {
    constructor(message = 'API limit reached, try again later.', originalError = null) {
        super(message, 'RATE_LIMIT', originalError);
        this.name = 'RateLimitError';
    }
}

class TimeoutError extends LLMError {
    constructor(message = 'Request timed out, please try again', originalError = null) {
        super(message, 'TIMEOUT', originalError);
        this.name = 'TimeoutError';
    }
}

class AuthenticationError extends LLMError {
    constructor(message = 'Authentication failed with Gemini API', originalError = null) {
        super(message, 'AUTHENTICATION', originalError);
        this.name = 'AuthenticationError';
    }
}

class ContentPolicyError extends LLMError {
    constructor(message = 'Unable to generate response due to content policy', originalError = null) {
        super(message, 'CONTENT_POLICY', originalError);
        this.name = 'ContentPolicyError';
    }
}

/**
 * LLM Client for Google Gemini 1.5 Flash API integration
 */
class LLMClient {
    constructor() {
        this.genAI = null;
        this.model = null;
        this.isInitialized = false;
    }

    /**
     * Initialize the Gemini API client with API key validation
     * @returns {boolean} True if initialization successful, false otherwise
     */
    initialize() {
        try {
            if (!this.validateApiKey()) {
                return false;
            }

            this.genAI = new GoogleGenerativeAI(config.GEMINI_API_KEY);
            this.model = this.genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
            this.isInitialized = true;
            
            logger.info('Gemini API client initialized successfully');
            return true;
        } catch (error) {
            logger.error('Failed to initialize Gemini API client', error);
            return false;
        }
    }

    /**
     * Validate the Gemini API key
     * @returns {boolean} True if API key is valid, false otherwise
     */
    validateApiKey() {
        if (!config.GEMINI_API_KEY) {
            logger.error('GEMINI_API_KEY is not set in environment variables');
            return false;
        }

        if (config.GEMINI_API_KEY.length < 10) {
            logger.error('GEMINI_API_KEY appears to be invalid (too short)');
            return false;
        }

        // Check for common placeholder patterns
        const placeholderPatterns = [
            'your_gemini_api_key_here',
            'placeholder',
            'change_me',
            'replace_me'
        ];

        const isPlaceholder = placeholderPatterns.some(pattern => 
            config.GEMINI_API_KEY.toLowerCase().includes(pattern.toLowerCase())
        );

        if (isPlaceholder) {
            logger.error('GEMINI_API_KEY contains placeholder value, please set a real API key');
            return false;
        }

        logger.debug('Gemini API key validation passed');
        return true;
    }

    /**
     * Generate a response using Gemini 1.5 Flash with comprehensive error handling
     * @param {string} prompt - The prompt to send to the API
     * @param {number} timeoutMs - Timeout in milliseconds (default: 15000)
     * @returns {Promise<string>} The generated response
     * @throws {LLMError} If the API call fails or client is not initialized
     */
    async generateResponse(prompt, timeoutMs = 15000) {
        const startTime = Date.now();
        
        if (!this.isInitialized) {
            throw new LLMError('LLM client is not initialized. Call initialize() first.', 'INITIALIZATION');
        }

        if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
            throw new LLMError('Prompt must be a non-empty string', 'INVALID_INPUT');
        }

        try {
            logger.debug('Sending request to Gemini API', { promptLength: prompt.length, timeout: timeoutMs });
            
            // Create a timeout promise
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => {
                    reject(new TimeoutError(`Request timed out after ${timeoutMs}ms`));
                }, timeoutMs);
            });

            // Race between the API call and timeout
            const apiPromise = this.model.generateContent(prompt);
            const result = await Promise.race([apiPromise, timeoutPromise]);
            
            const response = await result.response;
            const text = response.text();

            if (!text || text.trim().length === 0) {
                throw new LLMError('Received empty response from Gemini API', 'EMPTY_RESPONSE');
            }

            const responseTime = Date.now() - startTime;
            
            // Log successful API call
            logger.logApiCall('gemini', 'generateContent', true, responseTime, {
                promptLength: prompt.length,
                responseLength: text.length,
                timeout: timeoutMs
            });

            logger.info('Successfully generated response from Gemini API', { 
                responseLength: text.length,
                responseTime
            });

            return text.trim();
        } catch (error) {
            const responseTime = Date.now() - startTime;
            
            // Handle the error and convert to appropriate LLMError type
            const handledError = this.handleApiError(error);
            
            // Log failed API call
            logger.logApiCall('gemini', 'generateContent', false, responseTime, {
                promptLength: prompt.length,
                errorType: handledError.constructor.name,
                errorMessage: handledError.message,
                timeout: timeoutMs
            });
            
            logger.error('Failed to generate response from Gemini API', handledError, {
                promptLength: prompt.length,
                errorType: handledError.constructor.name,
                originalErrorType: error.constructor.name,
                responseTime
            });
            
            throw handledError;
        }
    }

    /**
     * Handle and categorize API errors
     * @param {Error} error - The original error from the API
     * @returns {LLMError} Categorized error with user-friendly message
     */
    handleApiError(error) {
        // If it's already one of our custom errors, return as-is
        if (error instanceof LLMError) {
            return error;
        }

        const errorMessage = error.message?.toLowerCase() || '';
        const errorString = error.toString().toLowerCase();

        // Rate limit detection
        if (errorMessage.includes('quota') || 
            errorMessage.includes('rate limit') ||
            errorMessage.includes('too many requests') ||
            errorString.includes('429') ||
            error.status === 429) {
            return new RateLimitError('API limit reached, try again later.', error);
        }

        // Authentication errors
        if (errorMessage.includes('api key') ||
            errorMessage.includes('authentication') ||
            errorMessage.includes('unauthorized') ||
            errorString.includes('401') ||
            error.status === 401) {
            return new AuthenticationError('Authentication failed with Gemini API', error);
        }

        // Content policy violations
        if (errorMessage.includes('safety') ||
            errorMessage.includes('policy') ||
            errorMessage.includes('blocked') ||
            errorMessage.includes('harmful')) {
            return new ContentPolicyError('Unable to generate response due to content policy', error);
        }

        // Timeout errors (already handled above, but just in case)
        if (error instanceof TimeoutError) {
            return error;
        }

        // Network/connection errors
        if (errorMessage.includes('network') ||
            errorMessage.includes('connection') ||
            errorMessage.includes('timeout') ||
            errorMessage.includes('enotfound') ||
            errorMessage.includes('econnreset')) {
            return new LLMError('Network error occurred, please try again', 'NETWORK', error);
        }

        // Server errors
        if (errorString.includes('500') ||
            errorString.includes('502') ||
            errorString.includes('503') ||
            errorString.includes('504') ||
            error.status >= 500) {
            return new LLMError('Server error occurred, please try again later', 'SERVER', error);
        }

        // Generic fallback
        return new LLMError('An unexpected error occurred while generating response', 'GENERIC', error);
    }

    /**
     * Check if the client is properly initialized
     * @returns {boolean} True if initialized, false otherwise
     */
    isReady() {
        return this.isInitialized && this.genAI !== null && this.model !== null;
    }

    /**
     * Get a user-friendly error message for display in Discord
     * @param {Error} error - The error to get a message for
     * @returns {string} User-friendly error message
     */
    getUserFriendlyErrorMessage(error) {
        if (error instanceof RateLimitError) {
            return 'API limit reached, try again later.';
        }
        
        if (error instanceof TimeoutError) {
            return 'Request timed out, please try again.';
        }
        
        if (error instanceof AuthenticationError) {
            return 'Service temporarily unavailable, please try again later.';
        }
        
        if (error instanceof ContentPolicyError) {
            return 'Unable to generate response due to content policy.';
        }
        
        if (error instanceof LLMError) {
            switch (error.type) {
                case 'NETWORK':
                    return 'Network error occurred, please try again.';
                case 'SERVER':
                    return 'Server error occurred, please try again later.';
                case 'INITIALIZATION':
                    return 'Service is not ready, please try again later.';
                case 'INVALID_INPUT':
                    return 'Invalid input provided.';
                case 'EMPTY_RESPONSE':
                    return 'Unable to generate response, please try again.';
                default:
                    return 'An unexpected error occurred, please try again.';
            }
        }
        
        // Fallback for any other error types
        return 'An unexpected error occurred, please try again.';
    }
}

// Create and export a singleton instance
const llmClient = new LLMClient();

export { 
    llmClient, 
    LLMClient,
    LLMError,
    RateLimitError,
    TimeoutError,
    AuthenticationError,
    ContentPolicyError
};