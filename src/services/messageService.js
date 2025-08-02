import { logger } from '../utils/logger.js';
import { isValidDiscordId, validateSecureInput } from '../utils/security.js';

/**
 * Message service for handling Discord message interactions
 * Provides functionality to detect reply context, extract message content,
 * and handle various interaction scenarios
 */

/**
 * Rate limiting for user interactions to prevent abuse
 */
const userRateLimit = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 10; // Max 10 requests per minute per user

/**
 * Check if user is rate limited
 * @param {string} userId - Discord user ID
 * @returns {boolean} True if user is rate limited
 */
function isRateLimited(userId) {
    const now = Date.now();
    const userRequests = userRateLimit.get(userId) || [];
    
    // Remove old requests outside the window
    const recentRequests = userRequests.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW);
    
    // Update the user's request history
    userRateLimit.set(userId, recentRequests);
    
    // Check if user has exceeded the limit
    if (recentRequests.length >= MAX_REQUESTS_PER_WINDOW) {
        logger.warn('User rate limited', {
            userId,
            requestCount: recentRequests.length,
            windowMs: RATE_LIMIT_WINDOW
        });
        return true;
    }
    
    // Add current request
    recentRequests.push(now);
    userRateLimit.set(userId, recentRequests);
    
    return false;
}

/**
 * Detects the context of a Discord interaction
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction object
 * @returns {object} Context information about the interaction
 */
function detectInteractionContext(interaction) {
    const context = {
        isReply: false,
        hasUserInput: false,
        targetMessage: null,
        userInput: null
    };

    // Check if this is a reply to another message
    if (interaction.targetMessage) {
        context.isReply = true;
        context.targetMessage = interaction.targetMessage;
        logger.debug('Detected reply interaction', { 
            targetMessageId: interaction.targetMessage.id,
            targetAuthor: interaction.targetMessage.author.username 
        });
    }

    // Check for user input text parameter
    const textInput = interaction.options.getString('text');
    if (textInput && textInput.trim()) {
        context.hasUserInput = true;
        context.userInput = textInput.trim();
        logger.debug('Detected user input text', { 
            inputLength: textInput.length 
        });
    }

    return context;
}

/**
 * Retrieves the target message from a Discord interaction
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction object
 * @returns {Promise<import('discord.js').Message|null>} Target message or null if not available
 */
async function getTargetMessage(interaction) {
    try {
        // If interaction has a target message (reply context), return it directly
        if (interaction.targetMessage) {
            logger.debug('Retrieved target message from interaction', {
                messageId: interaction.targetMessage.id,
                author: interaction.targetMessage.author.username,
                contentLength: interaction.targetMessage.content.length
            });
            return interaction.targetMessage;
        }

        logger.debug('No target message found in interaction');
        return null;
    } catch (error) {
        logger.error('Failed to retrieve target message', error);
        return null;
    }
}

/**
 * Extracts and validates content from a Discord message
 * @param {import('discord.js').Message} message - Discord message object
 * @returns {object} Extracted message information
 */
function extractMessageContent(message) {
    if (!message) {
        return {
            content: null,
            author: null,
            timestamp: null,
            isValid: false,
            error: 'Message is null or undefined'
        };
    }

    try {
        const extracted = {
            content: message.content || '',
            author: {
                username: message.author.username,
                id: message.author.id,
                bot: message.author.bot
            },
            timestamp: message.createdAt,
            messageId: message.id,
            channelId: message.channelId,
            isValid: true,
            error: null
        };

        // Validate that we have some content to work with
        if (!extracted.content.trim() && !message.embeds?.length && !message.attachments?.size) {
            extracted.isValid = false;
            extracted.error = 'Message has no text content, embeds, or attachments';
        }

        logger.debug('Extracted message content', {
            messageId: extracted.messageId,
            contentLength: extracted.content.length,
            hasEmbeds: message.embeds?.length > 0,
            hasAttachments: message.attachments?.size > 0,
            isValid: extracted.isValid
        });

        return extracted;
    } catch (error) {
        logger.error('Failed to extract message content', error);
        return {
            content: null,
            author: null,
            timestamp: null,
            isValid: false,
            error: error.message
        };
    }
}

/**
 * Validates the context of a message interaction
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction object
 * @returns {Promise<object>} Validation result with context and error information
 */
async function validateMessageContext(interaction) {
    // Security: Check rate limiting first
    if (isRateLimited(interaction.user.id)) {
        return {
            isValid: false,
            context: null,
            targetContent: null,
            userInput: null,
            error: 'You are sending requests too quickly. Please wait a moment before trying again.'
        };
    }

    const context = detectInteractionContext(interaction);
    const result = {
        isValid: false,
        context,
        targetContent: null,
        userInput: null,
        error: null
    };

    try {
        // Case 1: Reply to another message
        if (context.isReply) {
            const targetMessage = await getTargetMessage(interaction);
            if (!targetMessage) {
                result.error = 'Cannot access the target message. It may have been deleted or you may not have permission to view it.';
                return result;
            }

            const extracted = extractMessageContent(targetMessage);
            if (!extracted.isValid) {
                result.error = extracted.error || 'Target message has no usable content.';
                return result;
            }

            result.targetContent = extracted;
            result.isValid = true;
            logger.info('Validated reply context successfully', {
                targetMessageId: targetMessage.id,
                targetAuthor: extracted.author.username
            });
            return result;
        }

        // Case 2: Standalone usage with user input
        if (context.hasUserInput) {
            result.userInput = context.userInput;
            result.isValid = true;
            logger.info('Validated standalone usage with user input', {
                inputLength: context.userInput.length
            });
            return result;
        }

        // Case 3: No target message and no user input - invalid usage
        result.error = 'Please reply to a message or include text with your command.';
        logger.warn('Invalid usage: no target message or user input provided');
        return result;

    } catch (error) {
        logger.error('Error validating message context', error, {
            userId: interaction.user.id,
            channelId: interaction.channelId,
            guildId: interaction.guildId
        });
        
        // Security: Don't expose internal error details to users
        result.error = 'An error occurred while processing your request. Please try again.';
        return result;
    }
}

/**
 * Handles cases where the target message is deleted or inaccessible
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction object
 * @param {Error} error - The error that occurred when trying to access the message
 * @returns {object} Error handling result
 */
function handleInaccessibleMessage(interaction, error) {
    logger.warn('Target message is inaccessible', {
        interactionId: interaction.id,
        userId: interaction.user.id,
        channelId: interaction.channelId,
        error: error.message
    });

    // Determine the most likely cause based on the error
    let userMessage = 'Cannot access the target message.';
    
    if (error.code === 10008) { // Unknown Message
        userMessage = 'The message you replied to has been deleted.';
    } else if (error.code === 50001) { // Missing Access
        userMessage = 'You do not have permission to access that message.';
    } else if (error.code === 50013) { // Missing Permissions
        userMessage = 'I do not have permission to access that message.';
    }

    return {
        handled: true,
        userMessage,
        shouldRetry: false
    };
}

export {
    detectInteractionContext,
    getTargetMessage,
    extractMessageContent,
    validateMessageContext,
    handleInaccessibleMessage
};