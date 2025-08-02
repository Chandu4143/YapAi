import { logger } from '../utils/logger.js';

/**
 * Prompt construction system for formatting messages for the Gemini API
 * Handles system instructions, input sanitization, and context preservation
 */

/**
 * Maximum length for user input to prevent API limits
 */
const MAX_INPUT_LENGTH = 4000;

/**
 * Maximum length for message content to include in context
 */
const MAX_MESSAGE_CONTENT_LENGTH = 2000;

/**
 * Generates system instructions for consistent AI behavior
 * @returns {string} System instruction text
 */
function buildSystemInstruction() {
    return `You are YapAi, a helpful Discord bot assistant. Your role is to provide thoughtful, engaging, and contextually appropriate responses to Discord users.

Guidelines for your responses:
- Be conversational and friendly, matching the tone of Discord chat
- Keep responses concise but informative (aim for 1-3 paragraphs)
- When replying to a message, acknowledge the context and respond appropriately
- Use Discord-friendly formatting when helpful (but don't overuse it)
- Be helpful and constructive in your responses
- Avoid overly formal language - keep it casual and approachable
- If asked about something you're unsure about, be honest about limitations
- Don't repeat the original message unless necessary for context

Remember: You're participating in a Discord conversation, so keep responses natural and engaging.`;
}

/**
 * Sanitizes and validates user input
 * @param {string} input - Raw user input
 * @returns {object} Sanitization result
 */
function sanitizeInput(input) {
    if (!input || typeof input !== 'string') {
        return {
            sanitized: '',
            isValid: false,
            error: 'Input is empty or not a string'
        };
    }

    // Trim whitespace
    let sanitized = input.trim();

    // Check length limits
    if (sanitized.length === 0) {
        return {
            sanitized: '',
            isValid: false,
            error: 'Input is empty after trimming'
        };
    }

    if (sanitized.length > MAX_INPUT_LENGTH) {
        logger.warn('Input exceeds maximum length', {
            originalLength: sanitized.length,
            maxLength: MAX_INPUT_LENGTH
        });
        
        // Truncate but try to end at a word boundary
        sanitized = sanitized.substring(0, MAX_INPUT_LENGTH);
        const lastSpace = sanitized.lastIndexOf(' ');
        if (lastSpace > MAX_INPUT_LENGTH * 0.8) {
            sanitized = sanitized.substring(0, lastSpace);
        }
        sanitized += '...';
    }

    // Enhanced security: Remove potentially problematic characters but preserve Discord formatting
    // Keep Discord markdown but remove other control characters and potential injection attempts
    sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    
    // Security: Remove potential prompt injection patterns
    const dangerousPatterns = [
        /system\s*:/gi,
        /assistant\s*:/gi,
        /user\s*:/gi,
        /\[INST\]/gi,
        /\[\/INST\]/gi,
        /<\|.*?\|>/gi,
        /###\s*system/gi,
        /###\s*assistant/gi,
        /###\s*user/gi
    ];
    
    dangerousPatterns.forEach(pattern => {
        sanitized = sanitized.replace(pattern, '');
    });
    
    // Security: Limit consecutive special characters to prevent pattern abuse
    sanitized = sanitized.replace(/[!@#$%^&*()_+=\[\]{}|;':",./<>?`~]{10,}/g, (match) => {
        return match.substring(0, 9);
    });

    logger.debug('Input sanitized', {
        originalLength: input.length,
        sanitizedLength: sanitized.length,
        wasTruncated: sanitized.endsWith('...')
    });

    return {
        sanitized,
        isValid: true,
        error: null
    };
}

/**
 * Builds a prompt for replying to a Discord message
 * @param {object} targetContent - Extracted content from the target message
 * @param {object} options - Additional options for prompt building
 * @returns {string} Formatted prompt for the LLM
 */
function buildReplyPrompt(targetContent, options = {}) {
    if (!targetContent || !targetContent.isValid) {
        throw new Error('Invalid target content provided');
    }

    const { includeAuthor = true, includeTimestamp = false } = options;

    // Sanitize the target message content
    const sanitizedContent = sanitizeInput(targetContent.content);
    if (!sanitizedContent.isValid) {
        throw new Error(`Cannot sanitize target content: ${sanitizedContent.error}`);
    }

    let contextInfo = '';
    if (includeAuthor && targetContent.author) {
        contextInfo += `Message from ${targetContent.author.username}`;
        if (includeTimestamp && targetContent.timestamp) {
            contextInfo += ` (${targetContent.timestamp.toLocaleString()})`;
        }
        contextInfo += ':\n';
    }

    const prompt = `${contextInfo}"${sanitizedContent.sanitized}"

Please provide a thoughtful response to this message.`;

    logger.debug('Built reply prompt', {
        targetAuthor: targetContent.author?.username,
        targetContentLength: targetContent.content.length,
        promptLength: prompt.length,
        includeAuthor,
        includeTimestamp
    });

    return prompt;
}

/**
 * Builds a prompt for standalone user input
 * @param {string} userInput - User's input text
 * @param {object} options - Additional options for prompt building
 * @returns {string} Formatted prompt for the LLM
 */
function buildStandalonePrompt(userInput, options = {}) {
    const sanitizedInput = sanitizeInput(userInput);
    if (!sanitizedInput.isValid) {
        throw new Error(`Cannot sanitize user input: ${sanitizedInput.error}`);
    }

    const prompt = sanitizedInput.sanitized;

    logger.debug('Built standalone prompt', {
        originalLength: userInput.length,
        sanitizedLength: sanitizedInput.sanitized.length,
        promptLength: prompt.length
    });

    return prompt;
}

/**
 * Main prompt building function that handles different contexts
 * @param {object} context - Message context from validateMessageContext
 * @param {object} options - Additional options for prompt building
 * @returns {object} Complete prompt structure for the LLM API
 */
function buildPrompt(context, options = {}) {
    if (!context || !context.isValid) {
        throw new Error('Invalid context provided for prompt building');
    }

    let userPrompt;

    try {
        if (context.targetContent) {
            // Reply context - build prompt based on target message
            userPrompt = buildReplyPrompt(context.targetContent, options);
        } else if (context.userInput) {
            // Standalone context - build prompt from user input
            userPrompt = buildStandalonePrompt(context.userInput, options);
        } else {
            throw new Error('Context has no target content or user input');
        }

        const systemInstruction = buildSystemInstruction();

        const promptStructure = {
            systemInstruction,
            userPrompt,
            metadata: {
                isReply: !!context.targetContent,
                hasUserInput: !!context.userInput,
                promptLength: userPrompt.length,
                systemInstructionLength: systemInstruction.length
            }
        };

        logger.info('Prompt built successfully', {
            isReply: promptStructure.metadata.isReply,
            hasUserInput: promptStructure.metadata.hasUserInput,
            totalLength: promptStructure.metadata.promptLength + promptStructure.metadata.systemInstructionLength
        });

        return promptStructure;

    } catch (error) {
        logger.error('Failed to build prompt', error);
        throw error;
    }
}

/**
 * Validates that a prompt structure is ready for API submission
 * @param {object} promptStructure - The prompt structure to validate
 * @returns {object} Validation result
 */
function validatePromptStructure(promptStructure) {
    const result = {
        isValid: false,
        errors: []
    };

    if (!promptStructure) {
        result.errors.push('Prompt structure is null or undefined');
        return result;
    }

    if (!promptStructure.systemInstruction || typeof promptStructure.systemInstruction !== 'string') {
        result.errors.push('System instruction is missing or not a string');
    }

    if (!promptStructure.userPrompt || typeof promptStructure.userPrompt !== 'string') {
        result.errors.push('User prompt is missing or not a string');
    }

    if (promptStructure.systemInstruction && promptStructure.systemInstruction.trim().length === 0) {
        result.errors.push('System instruction is empty');
    }

    if (promptStructure.userPrompt && promptStructure.userPrompt.trim().length === 0) {
        result.errors.push('User prompt is empty');
    }

    result.isValid = result.errors.length === 0;

    if (!result.isValid) {
        logger.warn('Prompt structure validation failed', { errors: result.errors });
    }

    return result;
}

export {
    buildPrompt,
    buildSystemInstruction,
    sanitizeInput,
    buildReplyPrompt,
    buildStandalonePrompt,
    validatePromptStructure,
    MAX_INPUT_LENGTH,
    MAX_MESSAGE_CONTENT_LENGTH
};