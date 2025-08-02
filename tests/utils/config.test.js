import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock the logger to avoid console output during tests
vi.mock('../../src/utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn()
    }
}));

// Mock dotenv to prevent loading actual .env file
vi.mock('dotenv', () => ({
    default: {
        config: vi.fn()
    }
}));

describe('Configuration Management', () => {
    let originalEnv;

    beforeEach(() => {
        // Store original environment variables
        originalEnv = { ...process.env };
        
        // Clear environment variables for clean test state
        delete process.env.DISCORD_TOKEN;
        delete process.env.CLIENT_ID;
        delete process.env.GEMINI_API_KEY;
        
        // Clear module cache to get fresh imports
        vi.resetModules();
    });

    afterEach(() => {
        // Restore original environment variables
        process.env = originalEnv;
        vi.clearAllMocks();
    });

    describe('validateConfig', () => {
        it('should return false when required environment variables are missing', async () => {
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });

        it('should return false when DISCORD_TOKEN is missing', async () => {
            process.env.CLIENT_ID = 'test_client_id';
            process.env.GEMINI_API_KEY = 'test_gemini_key';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });

        it('should return false when CLIENT_ID is missing', async () => {
            process.env.DISCORD_TOKEN = 'test_discord_token';
            process.env.GEMINI_API_KEY = 'test_gemini_key';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });

        it('should return false when GEMINI_API_KEY is missing', async () => {
            process.env.DISCORD_TOKEN = 'test_discord_token';
            process.env.CLIENT_ID = 'test_client_id';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });

        it('should return false when environment variables contain placeholder values', async () => {
            process.env.DISCORD_TOKEN = 'your_discord_bot_token_here';
            process.env.CLIENT_ID = 'your_discord_application_client_id_here';
            process.env.GEMINI_API_KEY = 'your_gemini_api_key_here';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });

        it('should return false for various placeholder patterns', async () => {
            const placeholderTests = [
                { DISCORD_TOKEN: 'placeholder', CLIENT_ID: 'test_id', GEMINI_API_KEY: 'test_key' },
                { DISCORD_TOKEN: 'test_token', CLIENT_ID: 'change_me', GEMINI_API_KEY: 'test_key' },
                { DISCORD_TOKEN: 'test_token', CLIENT_ID: 'test_id', GEMINI_API_KEY: 'replace_me' },
                { DISCORD_TOKEN: 'YOUR_TOKEN_HERE', CLIENT_ID: 'test_id', GEMINI_API_KEY: 'test_key' }
            ];

            for (const testCase of placeholderTests) {
                // Reset environment
                delete process.env.DISCORD_TOKEN;
                delete process.env.CLIENT_ID;
                delete process.env.GEMINI_API_KEY;
                
                // Set test values
                Object.assign(process.env, testCase);
                
                vi.resetModules();
                const { validateConfig } = await import('../../src/utils/config.js');
                const result = validateConfig();
                expect(result).toBe(false);
            }
        });

        it('should return true when all required environment variables are present and valid', async () => {
            process.env.DISCORD_TOKEN = 'valid_discord_token_123';
            process.env.CLIENT_ID = 'valid_client_id_456';
            process.env.GEMINI_API_KEY = 'valid_gemini_key_789';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(true);
        });

        it('should be case insensitive when detecting placeholders', async () => {
            process.env.DISCORD_TOKEN = 'YOUR_DISCORD_BOT_TOKEN_HERE';
            process.env.CLIENT_ID = 'test_client_id';
            process.env.GEMINI_API_KEY = 'test_gemini_key';
            
            const { validateConfig } = await import('../../src/utils/config.js');
            const result = validateConfig();
            expect(result).toBe(false);
        });
    });

    describe('loadConfig', () => {
        it('should return null when validation fails', async () => {
            const { loadConfig } = await import('../../src/utils/config.js');
            const result = loadConfig();
            expect(result).toBeNull();
        });

        it('should return config object when validation passes', async () => {
            process.env.DISCORD_TOKEN = 'valid_discord_token';
            process.env.CLIENT_ID = 'valid_client_id';
            process.env.GEMINI_API_KEY = 'valid_gemini_key';
            
            const { loadConfig } = await import('../../src/utils/config.js');
            const result = loadConfig();
            expect(result).toEqual({
                DISCORD_TOKEN: 'valid_discord_token',
                CLIENT_ID: 'valid_client_id',
                GEMINI_API_KEY: 'valid_gemini_key'
            });
        });

        it('should return the same config object as the exported config', async () => {
            process.env.DISCORD_TOKEN = 'test_token';
            process.env.CLIENT_ID = 'test_id';
            process.env.GEMINI_API_KEY = 'test_key';
            
            const { loadConfig, config } = await import('../../src/utils/config.js');
            const result = loadConfig();
            expect(result).toBe(config);
        });
    });

    describe('config object', () => {
        it('should reflect current environment variables', async () => {
            process.env.DISCORD_TOKEN = 'env_token';
            process.env.CLIENT_ID = 'env_id';
            process.env.GEMINI_API_KEY = 'env_key';
            
            const { config: freshConfig } = await import('../../src/utils/config.js');
            
            expect(freshConfig.DISCORD_TOKEN).toBe('env_token');
            expect(freshConfig.CLIENT_ID).toBe('env_id');
            expect(freshConfig.GEMINI_API_KEY).toBe('env_key');
        });
    });
});