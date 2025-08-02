import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    detectInteractionContext,
    getTargetMessage,
    extractMessageContent,
    validateMessageContext,
    handleInaccessibleMessage
} from '../../src/services/messageService.js';

// Mock the logger
vi.mock('../../src/utils/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn()
    }
}));

describe('Message Service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('detectInteractionContext', () => {
        it('should detect reply interaction with target message', () => {
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    author: { username: 'testuser' }
                },
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            const context = detectInteractionContext(mockInteraction);

            expect(context.isReply).toBe(true);
            expect(context.hasUserInput).toBe(false);
            expect(context.targetMessage).toBe(mockInteraction.targetMessage);
            expect(context.userInput).toBeNull();
        });

        it('should detect user input without reply', () => {
            const mockInteraction = {
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue('User input text')
                }
            };

            const context = detectInteractionContext(mockInteraction);

            expect(context.isReply).toBe(false);
            expect(context.hasUserInput).toBe(true);
            expect(context.targetMessage).toBeNull();
            expect(context.userInput).toBe('User input text');
        });

        it('should detect both reply and user input', () => {
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    author: { username: 'testuser' }
                },
                options: {
                    getString: vi.fn().mockReturnValue('Additional text')
                }
            };

            const context = detectInteractionContext(mockInteraction);

            expect(context.isReply).toBe(true);
            expect(context.hasUserInput).toBe(true);
            expect(context.targetMessage).toBe(mockInteraction.targetMessage);
            expect(context.userInput).toBe('Additional text');
        });

        it('should handle empty user input', () => {
            const mockInteraction = {
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue('   ')
                }
            };

            const context = detectInteractionContext(mockInteraction);

            expect(context.hasUserInput).toBe(false);
            expect(context.userInput).toBeNull();
        });

        it('should handle null user input', () => {
            const mockInteraction = {
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            const context = detectInteractionContext(mockInteraction);

            expect(context.hasUserInput).toBe(false);
            expect(context.userInput).toBeNull();
        });
    });

    describe('getTargetMessage', () => {
        it('should return target message when available', async () => {
            const mockTargetMessage = {
                id: 'message123',
                author: { username: 'testuser' },
                content: 'Test message content'
            };

            const mockInteraction = {
                targetMessage: mockTargetMessage
            };

            const result = await getTargetMessage(mockInteraction);
            expect(result).toBe(mockTargetMessage);
        });

        it('should return null when no target message', async () => {
            const mockInteraction = {
                targetMessage: null
            };

            const result = await getTargetMessage(mockInteraction);
            expect(result).toBeNull();
        });

        it('should handle errors gracefully', async () => {
            const mockInteraction = {
                get targetMessage() {
                    throw new Error('Access denied');
                }
            };

            const result = await getTargetMessage(mockInteraction);
            expect(result).toBeNull();
        });
    });

    describe('extractMessageContent', () => {
        it('should extract valid message content', () => {
            const mockMessage = {
                content: 'Test message content',
                author: {
                    username: 'testuser',
                    id: 'user123',
                    bot: false
                },
                createdAt: new Date('2024-01-01T12:00:00Z'),
                id: 'message123',
                channelId: 'channel456'
            };

            const result = extractMessageContent(mockMessage);

            expect(result.isValid).toBe(true);
            expect(result.content).toBe('Test message content');
            expect(result.author.username).toBe('testuser');
            expect(result.author.id).toBe('user123');
            expect(result.author.bot).toBe(false);
            expect(result.messageId).toBe('message123');
            expect(result.channelId).toBe('channel456');
            expect(result.error).toBeNull();
        });

        it('should handle null message', () => {
            const result = extractMessageContent(null);

            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Message is null or undefined');
        });

        it('should handle message with no content', () => {
            const mockMessage = {
                content: '',
                author: {
                    username: 'testuser',
                    id: 'user123',
                    bot: false
                },
                createdAt: new Date(),
                id: 'message123',
                channelId: 'channel456',
                embeds: [],
                attachments: new Map()
            };

            const result = extractMessageContent(mockMessage);

            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Message has no text content, embeds, or attachments');
        });

        it('should consider message valid with embeds', () => {
            const mockMessage = {
                content: '',
                author: {
                    username: 'testuser',
                    id: 'user123',
                    bot: false
                },
                createdAt: new Date(),
                id: 'message123',
                channelId: 'channel456',
                embeds: [{ title: 'Test embed' }],
                attachments: new Map()
            };

            const result = extractMessageContent(mockMessage);

            expect(result.isValid).toBe(true);
        });

        it('should consider message valid with attachments', () => {
            const mockMessage = {
                content: '',
                author: {
                    username: 'testuser',
                    id: 'user123',
                    bot: false
                },
                createdAt: new Date(),
                id: 'message123',
                channelId: 'channel456',
                embeds: [],
                attachments: new Map([['attachment1', { name: 'test.jpg' }]])
            };

            const result = extractMessageContent(mockMessage);

            expect(result.isValid).toBe(true);
        });

        it('should handle extraction errors', () => {
            const mockMessage = {
                get content() {
                    throw new Error('Content access error');
                }
            };

            const result = extractMessageContent(mockMessage);

            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Content access error');
        });
    });

    describe('validateMessageContext', () => {
        it('should validate reply context successfully', async () => {
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    content: 'Test message content',
                    author: {
                        username: 'testuser',
                        id: 'user123',
                        bot: false
                    },
                    createdAt: new Date(),
                    channelId: 'channel456'
                },
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            const result = await validateMessageContext(mockInteraction);

            expect(result.isValid).toBe(true);
            expect(result.targetContent).toBeDefined();
            expect(result.targetContent.content).toBe('Test message content');
            expect(result.error).toBeNull();
        });

        it('should validate standalone usage with user input', async () => {
            const mockInteraction = {
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue('User input text')
                }
            };

            const result = await validateMessageContext(mockInteraction);

            expect(result.isValid).toBe(true);
            expect(result.userInput).toBe('User input text');
            expect(result.targetContent).toBeNull();
            expect(result.error).toBeNull();
        });

        it('should reject invalid usage with no target or input', async () => {
            const mockInteraction = {
                targetMessage: null,
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            const result = await validateMessageContext(mockInteraction);

            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Please reply to a message or include text with your command.');
        });

        it('should handle inaccessible target message', async () => {
            // Test the case where we have a reply context but the target message becomes inaccessible
            // We'll simulate this by creating a mock where getTargetMessage returns null
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    author: { username: 'testuser' }
                },
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            // Mock getTargetMessage to return null (simulating deleted/inaccessible message)
            vi.spyOn(await import('../../src/services/messageService.js'), 'getTargetMessage')
                .mockResolvedValueOnce(null);

            const result = await validateMessageContext(mockInteraction);

            expect(result.isValid).toBe(false);
            expect(result.error).toContain('Cannot access the target message');
        });

        it('should handle target message with no content', async () => {
            const mockInteraction = {
                targetMessage: {
                    id: 'message123',
                    content: '',
                    author: {
                        username: 'testuser',
                        id: 'user123',
                        bot: false
                    },
                    createdAt: new Date(),
                    channelId: 'channel456',
                    embeds: [],
                    attachments: new Map()
                },
                options: {
                    getString: vi.fn().mockReturnValue(null)
                }
            };

            const result = await validateMessageContext(mockInteraction);

            expect(result.isValid).toBe(false);
            expect(result.error).toBe('Message has no text content, embeds, or attachments');
        });
    });

    describe('handleInaccessibleMessage', () => {
        it('should handle unknown message error', () => {
            const mockInteraction = {
                id: 'interaction123',
                user: { id: 'user123' },
                channelId: 'channel456'
            };

            const error = { code: 10008, message: 'Unknown Message' };

            const result = handleInaccessibleMessage(mockInteraction, error);

            expect(result.handled).toBe(true);
            expect(result.userMessage).toBe('The message you replied to has been deleted.');
            expect(result.shouldRetry).toBe(false);
        });

        it('should handle missing access error', () => {
            const mockInteraction = {
                id: 'interaction123',
                user: { id: 'user123' },
                channelId: 'channel456'
            };

            const error = { code: 50001, message: 'Missing Access' };

            const result = handleInaccessibleMessage(mockInteraction, error);

            expect(result.handled).toBe(true);
            expect(result.userMessage).toBe('You do not have permission to access that message.');
        });

        it('should handle missing permissions error', () => {
            const mockInteraction = {
                id: 'interaction123',
                user: { id: 'user123' },
                channelId: 'channel456'
            };

            const error = { code: 50013, message: 'Missing Permissions' };

            const result = handleInaccessibleMessage(mockInteraction, error);

            expect(result.handled).toBe(true);
            expect(result.userMessage).toBe('I do not have permission to access that message.');
        });

        it('should handle generic errors', () => {
            const mockInteraction = {
                id: 'interaction123',
                user: { id: 'user123' },
                channelId: 'channel456'
            };

            const error = { code: 99999, message: 'Unknown error' };

            const result = handleInaccessibleMessage(mockInteraction, error);

            expect(result.handled).toBe(true);
            expect(result.userMessage).toBe('Cannot access the target message.');
        });
    });
});