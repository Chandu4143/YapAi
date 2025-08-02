import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    buildPrompt,
    buildSystemInstruction,
    sanitizeInput,
    buildReplyPrompt,
    buildStandalonePrompt,
    validatePromptStructure,
    MAX_INPUT_LENGTH,
    MAX_MESSAGE_CONTENT_LENGTH
} from '../../src/services/promptBuilder.js';

// Mock the logger
vi.mock('../../src/utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn()
    }
}));

describe('Prompt Builder Service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('buildSystemInstruction', () => {
        it('should return a system instruction string', () => {
            const instruction = buildSystemInstruction();
            
            expect(typeof instruction).toBe('string');
            expect(instruction.length).toBeGreaterThan(0);
            expect(instruction).toContain('YapAi');
            expect(instruction).toContain('Discord');
        });

        it('should include guidelines for responses', () => {
            const instruction = buildSystemInstruction();
            
            expect(instruction).toContain('conversational');
            expect(instruction).toContain('friendly');
            expect(instruction).toContain('contextually appropriate');
        });
    });

    describe('sanitizeInput', () => {
        it('should sanitize valid input', () => {
            const result = sanitizeInput('Hello world!');
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized).toBe('Hello world!');
            expect(result.error).toBeNull();
        });

        it('should trim whitespace', () => {
            const result = sanitizeInput('  Hello world!  ');
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized).toBe('Hello world!');
        });

        it('should reject null input', () => {
            const result = sanitizeInput(null);
            
            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Input is empty or not a string');
        });

        it('should reject undefined input', () => {
            const result = sanitizeInput(undefined);
            
            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Input is empty or not a string');
        });

        it('should reject non-string input', () => {
            const result = sanitizeInput(123);
            
            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Input is empty or not a string');
        });

        it('should reject empty string after trimming', () => {
            const result = sanitizeInput('   ');
            
            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Input is empty after trimming');
        });

        it('should truncate long input', () => {
            const longInput = 'a'.repeat(MAX_INPUT_LENGTH + 100);
            const result = sanitizeInput(longInput);
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized.length).toBeLessThanOrEqual(MAX_INPUT_LENGTH + 3); // +3 for '...'
            expect(result.sanitized).toContain('...');
        });

        it('should truncate at word boundary when possible', () => {
            const longInput = 'word '.repeat(1000) + 'final';
            const result = sanitizeInput(longInput);
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized).toContain('...');
            expect(result.sanitized).not.toContain('final');
        });

        it('should remove control characters', () => {
            const inputWithControlChars = 'Hello\x00\x08world\x1F!';
            const result = sanitizeInput(inputWithControlChars);
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized).toBe('Helloworld!');
        });

        it('should preserve Discord markdown', () => {
            const inputWithMarkdown = '**bold** *italic* `code` ~~strikethrough~~';
            const result = sanitizeInput(inputWithMarkdown);
            
            expect(result.isValid).toBe(true);
            expect(result.sanitized).toBe(inputWithMarkdown);
        });
    });

    describe('buildReplyPrompt', () => {
        const mockTargetContent = {
            content: 'Original message content',
            author: {
                username: 'testuser',
                id: 'user123',
                bot: false
            },
            timestamp: new Date('2024-01-01T12:00:00Z'),
            isValid: true
        };

        it('should build reply prompt with author info', () => {
            const prompt = buildReplyPrompt(mockTargetContent);
            
            expect(prompt).toContain('Message from testuser');
            expect(prompt).toContain('Original message content');
            expect(prompt).toContain('Please provide a thoughtful response');
        });

        it('should build reply prompt without author info', () => {
            const prompt = buildReplyPrompt(mockTargetContent, { includeAuthor: false });
            
            expect(prompt).not.toContain('Message from testuser');
            expect(prompt).toContain('Original message content');
        });

        it('should include timestamp when requested', () => {
            const prompt = buildReplyPrompt(mockTargetContent, { 
                includeAuthor: true, 
                includeTimestamp: true 
            });
            
            expect(prompt).toContain('testuser');
            expect(prompt).toContain('2024');
        });

        it('should throw error for invalid target content', () => {
            const invalidContent = {
                content: 'Test',
                isValid: false
            };

            expect(() => buildReplyPrompt(invalidContent))
                .toThrow('Invalid target content provided');
        });

        it('should throw error for null target content', () => {
            expect(() => buildReplyPrompt(null))
                .toThrow('Invalid target content provided');
        });

        it('should handle content that fails sanitization', () => {
            const invalidTargetContent = {
                content: '',
                author: { username: 'testuser' },
                isValid: true
            };

            expect(() => buildReplyPrompt(invalidTargetContent))
                .toThrow('Cannot sanitize target content');
        });
    });

    describe('buildStandalonePrompt', () => {
        it('should build standalone prompt from user input', () => {
            const prompt = buildStandalonePrompt('User question here');
            
            expect(prompt).toBe('User question here');
        });

        it('should sanitize user input', () => {
            const prompt = buildStandalonePrompt('  User question  ');
            
            expect(prompt).toBe('User question');
        });

        it('should throw error for invalid input', () => {
            expect(() => buildStandalonePrompt(''))
                .toThrow('Cannot sanitize user input');
            
            expect(() => buildStandalonePrompt(null))
                .toThrow('Cannot sanitize user input');
        });
    });

    describe('buildPrompt', () => {
        const mockReplyContext = {
            isValid: true,
            targetContent: {
                content: 'Original message',
                author: { username: 'testuser' },
                isValid: true
            },
            userInput: null
        };

        const mockStandaloneContext = {
            isValid: true,
            targetContent: null,
            userInput: 'User input text'
        };

        it('should build prompt for reply context', () => {
            const result = buildPrompt(mockReplyContext);
            
            expect(result.systemInstruction).toBeDefined();
            expect(result.userPrompt).toContain('Original message');
            expect(result.metadata.isReply).toBe(true);
            expect(result.metadata.hasUserInput).toBe(false);
        });

        it('should build prompt for standalone context', () => {
            const result = buildPrompt(mockStandaloneContext);
            
            expect(result.systemInstruction).toBeDefined();
            expect(result.userPrompt).toBe('User input text');
            expect(result.metadata.isReply).toBe(false);
            expect(result.metadata.hasUserInput).toBe(true);
        });

        it('should throw error for invalid context', () => {
            const invalidContext = { isValid: false };
            
            expect(() => buildPrompt(invalidContext))
                .toThrow('Invalid context provided for prompt building');
        });

        it('should throw error for null context', () => {
            expect(() => buildPrompt(null))
                .toThrow('Invalid context provided for prompt building');
        });

        it('should throw error for context with no content or input', () => {
            const emptyContext = {
                isValid: true,
                targetContent: null,
                userInput: null
            };
            
            expect(() => buildPrompt(emptyContext))
                .toThrow('Context has no target content or user input');
        });

        it('should include metadata in result', () => {
            const result = buildPrompt(mockReplyContext);
            
            expect(result.metadata).toBeDefined();
            expect(result.metadata.promptLength).toBeGreaterThan(0);
            expect(result.metadata.systemInstructionLength).toBeGreaterThan(0);
        });
    });

    describe('validatePromptStructure', () => {
        const validPromptStructure = {
            systemInstruction: 'System instruction text',
            userPrompt: 'User prompt text',
            metadata: {}
        };

        it('should validate correct prompt structure', () => {
            const result = validatePromptStructure(validPromptStructure);
            
            expect(result.isValid).toBe(true);
            expect(result.errors).toHaveLength(0);
        });

        it('should reject null prompt structure', () => {
            const result = validatePromptStructure(null);
            
            expect(result.isValid).toBe(false);
            expect(result.errors).toContain('Prompt structure is null or undefined');
        });

        it('should reject missing system instruction', () => {
            const invalidStructure = {
                userPrompt: 'User prompt text'
            };
            
            const result = validatePromptStructure(invalidStructure);
            
            expect(result.isValid).toBe(false);
            expect(result.errors).toContain('System instruction is missing or not a string');
        });

        it('should reject missing user prompt', () => {
            const invalidStructure = {
                systemInstruction: 'System instruction text'
            };
            
            const result = validatePromptStructure(invalidStructure);
            
            expect(result.isValid).toBe(false);
            expect(result.errors).toContain('User prompt is missing or not a string');
        });

        it('should reject empty system instruction', () => {
            const invalidStructure = {
                systemInstruction: '   ',
                userPrompt: 'User prompt text'
            };
            
            const result = validatePromptStructure(invalidStructure);
            
            expect(result.isValid).toBe(false);
            expect(result.errors).toContain('System instruction is empty');
        });

        it('should reject empty user prompt', () => {
            const invalidStructure = {
                systemInstruction: 'System instruction text',
                userPrompt: '   '
            };
            
            const result = validatePromptStructure(invalidStructure);
            
            expect(result.isValid).toBe(false);
            expect(result.errors).toContain('User prompt is empty');
        });

        it('should collect multiple errors', () => {
            const invalidStructure = {
                systemInstruction: '',
                userPrompt: null
            };
            
            const result = validatePromptStructure(invalidStructure);
            
            expect(result.isValid).toBe(false);
            expect(result.errors.length).toBeGreaterThan(1);
        });
    });

    describe('Constants', () => {
        it('should export MAX_INPUT_LENGTH constant', () => {
            expect(typeof MAX_INPUT_LENGTH).toBe('number');
            expect(MAX_INPUT_LENGTH).toBeGreaterThan(0);
        });

        it('should export MAX_MESSAGE_CONTENT_LENGTH constant', () => {
            expect(typeof MAX_MESSAGE_CONTENT_LENGTH).toBe('number');
            expect(MAX_MESSAGE_CONTENT_LENGTH).toBeGreaterThan(0);
        });
    });
});