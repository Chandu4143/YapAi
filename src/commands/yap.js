import { SlashCommandBuilder } from 'discord.js';
import { validateMessageContext } from '../services/messageService.js';
import { buildPrompt } from '../services/promptBuilder.js';
import { llmClient } from '../services/llmClient.js';
import { logger } from '../utils/logger.js';

/**
 * Formats AI response for proper Discord display
 * @param {string} response - Raw AI response
 * @returns {string} Formatted response for Discord
 */
function formatDiscordResponse(response) {
    if (!response || typeof response !== 'string') {
        return 'Unable to generate response.';
    }

    // Trim whitespace
    let formatted = response.trim();
    
    // Ensure response isn't too long for Discord (2000 character limit)
    if (formatted.length > 2000) {
        // Try to truncate at a sentence boundary
        const truncated = formatted.substring(0, 1950);
        const lastSentence = truncated.lastIndexOf('.');
        const lastNewline = truncated.lastIndexOf('\n');
        
        // Use the latest sentence or newline boundary, or just truncate
        const cutPoint = Math.max(lastSentence, lastNewline);
        if (cutPoint > 1800) {
            formatted = formatted.substring(0, cutPoint + 1) + '\n\n*[Response truncated]*';
        } else {
            formatted = formatted.substring(0, 1950) + '...\n\n*[Response truncated]*';
        }
    }
    
    return formatted;
}

/**
 * Determines the appropriate error message based on error type and context
 * @param {Error} error - The error that occurred
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction
 * @returns {Promise<string>} User-friendly error message
 */
async function determineErrorMessage(error, interaction) {
    // Handle Discord API errors (permissions, deleted messages, etc.)
    if (error.code) {
        switch (error.code) {
            case 10008: // Unknown Message
                return 'The message you replied to has been deleted.';
            case 50001: // Missing Access
                return 'You do not have permission to access that message.';
            case 50013: // Missing Permissions
                return 'I do not have permission to access that message.';
            case 50035: // Invalid Form Body
                return 'Invalid message format. Please try again.';
            default:
                logger.warn('Unhandled Discord API error', { 
                    code: error.code, 
                    message: error.message 
                });
                break;
        }
    }

    // Handle LLM client errors with user-friendly messages
    if (llmClient.getUserFriendlyErrorMessage) {
        const llmErrorMessage = llmClient.getUserFriendlyErrorMessage(error);
        if (llmErrorMessage !== 'An unexpected error occurred, please try again.') {
            return llmErrorMessage;
        }
    }

    // Handle specific error types
    const errorMessage = error.message?.toLowerCase() || '';
    
    if (errorMessage.includes('timeout') || errorMessage.includes('timed out')) {
        return 'Request timed out, please try again.';
    }
    
    if (errorMessage.includes('network') || errorMessage.includes('connection')) {
        return 'Network error occurred, please try again.';
    }
    
    if (errorMessage.includes('rate limit') || errorMessage.includes('quota')) {
        return 'API limit reached, try again later.';
    }

    // Default fallback
    return 'An unexpected error occurred while processing your request.';
}

/**
 * Handles error responses while maintaining the deferred reply pattern
 * @param {import('discord.js').CommandInteraction} interaction - Discord interaction
 * @param {string} errorMessage - User-friendly error message
 * @param {Error} originalError - The original error for logging
 */
async function handleErrorResponse(interaction, errorMessage, originalError) {
    try {
        // Try to edit the deferred reply with error message
        await interaction.editReply({
            content: errorMessage
        });
        
        logger.info('Successfully sent error response via editReply', {
            userId: interaction.user.id,
            errorMessage
        });
        
    } catch (editError) {
        logger.error('Failed to edit reply with error message', editError);
        
        // If editing fails, try to follow up (last resort)
        try {
            await interaction.followUp({
                content: errorMessage,
                ephemeral: true
            });
            
            logger.info('Successfully sent error response via followUp', {
                userId: interaction.user.id,
                errorMessage
            });
            
        } catch (followUpError) {
            logger.error('Failed to send follow-up error message', followUpError, {
                originalError: originalError.message,
                editError: editError.message,
                userId: interaction.user.id
            });
            
            // At this point, we've exhausted all options to respond to the user
            // Log the complete failure but don't throw to avoid crashing the bot
        }
    }
}

/**
 * /yap slash command implementation
 * Handles both reply-to-message and standalone usage with optional text parameter
 */
export default {
    data: new SlashCommandBuilder()
        .setName('yap')
        .setDescription('Generate an AI response to a message or your input')
        .addStringOption(option =>
            option
                .setName('text')
                .setDescription('Text to generate a response for (optional if replying to a message)')
                .setRequired(false)
        ),

    async execute(interaction) {
        const startTime = Date.now();
        let success = false;
        
        try {
            // Immediately defer the reply to show processing status
            await interaction.deferReply();
            logger.info('Deferred reply for /yap command', {
                userId: interaction.user.id,
                username: interaction.user.username,
                channelId: interaction.channelId,
                guildId: interaction.guildId
            });

            // Validate the message context and determine usage type
            const validation = await validateMessageContext(interaction);
            
            if (!validation.isValid) {
                // Send ephemeral error message for invalid usage
                await interaction.editReply({
                    content: validation.error
                });
                logger.warn('Invalid usage of /yap command', {
                    userId: interaction.user.id,
                    error: validation.error
                });
                
                // Log command usage with failure
                const responseTime = Date.now() - startTime;
                logger.logCommandUsage('yap', interaction.user.id, interaction.guildId, responseTime, false);
                return;
            }

            // Build the prompt based on the validated context
            const promptStructure = buildPrompt(validation);
            logger.debug('Built prompt for LLM', {
                isReply: promptStructure.metadata.isReply,
                hasUserInput: promptStructure.metadata.hasUserInput,
                promptLength: promptStructure.metadata.promptLength
            });

            // Generate AI response using the LLM client with API call tracking
            const llmStartTime = Date.now();
            const aiResponse = await llmClient.generateResponse(promptStructure.userPrompt);
            const llmResponseTime = Date.now() - llmStartTime;
            
            // Log the LLM API call
            logger.logApiCall('gemini', 'generateResponse', true, llmResponseTime, {
                promptLength: promptStructure.userPrompt.length,
                responseLength: aiResponse.length,
                isReply: promptStructure.metadata.isReply
            });
            
            // Format the response for Discord (ensure proper formatting)
            const formattedResponse = formatDiscordResponse(aiResponse);
            
            // Edit the deferred reply with the final AI response
            const discordStartTime = Date.now();
            await interaction.editReply({
                content: formattedResponse
            });
            const discordResponseTime = Date.now() - discordStartTime;
            
            // Log the Discord API call
            logger.logApiCall('discord', 'editReply', true, discordResponseTime, {
                responseLength: formattedResponse.length,
                userId: interaction.user.id
            });

            success = true;
            logger.info('Successfully processed /yap command', {
                userId: interaction.user.id,
                isReply: promptStructure.metadata.isReply,
                responseLength: aiResponse.length,
                totalResponseTime: Date.now() - startTime,
                llmResponseTime,
                discordResponseTime
            });

        } catch (error) {
            logger.error('Error executing /yap command', error, {
                userId: interaction.user.id,
                username: interaction.user.username,
                channelId: interaction.channelId,
                errorType: error.constructor.name,
                responseTime: Date.now() - startTime
            });

            // Log failed API call if it was an LLM error
            if (error.message && (error.message.includes('API') || error.message.includes('Gemini'))) {
                logger.logApiCall('gemini', 'generateResponse', false, Date.now() - startTime, {
                    errorType: error.constructor.name,
                    errorMessage: error.message
                });
            }

            // Determine appropriate error message for user based on error type
            let errorMessage = await determineErrorMessage(error, interaction);

            // Always try to maintain the deferred reply pattern
            await handleErrorResponse(interaction, errorMessage, error);
        } finally {
            // Always log command usage statistics
            const totalResponseTime = Date.now() - startTime;
            logger.logCommandUsage('yap', interaction.user.id, interaction.guildId, totalResponseTime, success);
        }
    }
};