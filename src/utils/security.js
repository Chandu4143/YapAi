import { logger } from './logger.js';

/**
 * Security utilities for input validation and sanitization
 */

/**
 * Validates Discord user ID format
 * @param {string} userId - Discord user ID to validate
 * @returns {boolean} True if valid Discord user ID format
 */
function isValidDiscordId(userId) {
    if (!userId || typeof userId !== 'string') {
        return false;
    }
    
    // Discord IDs are 17-19 digit snowflakes
    const discordIdPattern = /^\d{17,19}$/;
    return discordIdPattern.test(userId);
}

/**
 * Validates Discord guild ID format
 * @param {string} guildId - Discord guild ID to validate
 * @returns {boolean} True if valid Discord guild ID format
 */
function isValidGuildId(guildId) {
    if (!guildId || typeof guildId !== 'string') {
        return false;
    }
    
    // Discord IDs are 17-19 digit snowflakes
    const discordIdPattern = /^\d{17,19}$/;
    return discordIdPattern.test(guildId);
}

/**
 * Sanitizes user input to prevent various injection attacks
 * @param {string} input - User input to sanitize
 * @param {object} options - Sanitization options
 * @returns {string} Sanitized input
 */
function sanitizeUserInput(input, options = {}) {
    if (!input || typeof input !== 'string') {
        return '';
    }
    
    const {
        maxLength = 4000,
        allowMarkdown = true,
        removeControlChars = true,
        preventInjection = true
    } = options;
    
    let sanitized = input.trim();
    
    // Length validation
    if (sanitized.length > maxLength) {
        sanitized = sanitized.substring(0, maxLength);
        const lastSpace = sanitized.lastIndexOf(' ');
        if (lastSpace > maxLength * 0.8) {
            sanitized = sanitized.substring(0, lastSpace);
        }
        sanitized += '...';
    }
    
    // Remove control characters but preserve newlines and tabs if needed
    if (removeControlChars) {
        sanitized = sanitized.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    }
    
    // Prevent prompt injection attacks
    if (preventInjection) {
        const dangerousPatterns = [
            /system\s*:/gi,
            /assistant\s*:/gi,
            /user\s*:/gi,
            /\[INST\]/gi,
            /\[\/INST\]/gi,
            /<\|.*?\|>/gi,
            /###\s*system/gi,
            /###\s*assistant/gi,
            /###\s*user/gi,
            /\{\{.*?\}\}/gi, // Template injection
            /\$\{.*?\}/gi,   // Variable injection
        ];
        
        dangerousPatterns.forEach(pattern => {
            sanitized = sanitized.replace(pattern, '');
        });
    }
    
    // Limit consecutive special characters
    sanitized = sanitized.replace(/[!@#$%^&*()_+=\[\]{}|;':",./<>?`~]{15,}/g, (match) => {
        return match.substring(0, 14);
    });
    
    return sanitized;
}

/**
 * Validates that a string doesn't contain potential security threats
 * @param {string} input - Input to validate
 * @returns {object} Validation result
 */
function validateSecureInput(input) {
    const result = {
        isValid: true,
        threats: [],
        sanitized: input
    };
    
    if (!input || typeof input !== 'string') {
        result.isValid = false;
        result.threats.push('Invalid input type');
        return result;
    }
    
    // Check for potential SQL injection patterns (even though we don't use SQL)
    const sqlPatterns = [
        /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|UNION)\b)/gi,
        /(--|\/\*|\*\/|;)/g,
        /(\bOR\b|\bAND\b).*?[=<>]/gi
    ];
    
    sqlPatterns.forEach((pattern, index) => {
        if (pattern.test(input)) {
            result.threats.push(`Potential SQL injection pattern ${index + 1}`);
        }
    });
    
    // Check for script injection
    const scriptPatterns = [
        /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
        /javascript:/gi,
        /on\w+\s*=/gi,
        /<iframe\b/gi,
        /<object\b/gi,
        /<embed\b/gi
    ];
    
    scriptPatterns.forEach((pattern, index) => {
        if (pattern.test(input)) {
            result.threats.push(`Potential script injection pattern ${index + 1}`);
        }
    });
    
    // Check for command injection
    const commandPatterns = [
        /[;&|`$(){}]/g,
        /\b(rm|del|format|shutdown|reboot)\b/gi
    ];
    
    commandPatterns.forEach((pattern, index) => {
        if (pattern.test(input)) {
            result.threats.push(`Potential command injection pattern ${index + 1}`);
        }
    });
    
    if (result.threats.length > 0) {
        result.isValid = false;
        logger.warn('Security threats detected in input', {
            threats: result.threats,
            inputLength: input.length,
            inputPreview: input.substring(0, 100)
        });
    }
    
    // Sanitize the input
    result.sanitized = sanitizeUserInput(input);
    
    return result;
}

/**
 * Rate limiting implementation with sliding window
 */
class RateLimiter {
    constructor(windowMs = 60000, maxRequests = 10) {
        this.windowMs = windowMs;
        this.maxRequests = maxRequests;
        this.requests = new Map();
    }
    
    /**
     * Check if a request should be allowed
     * @param {string} identifier - Unique identifier (e.g., user ID)
     * @returns {object} Rate limit result
     */
    checkLimit(identifier) {
        const now = Date.now();
        const userRequests = this.requests.get(identifier) || [];
        
        // Remove old requests outside the window
        const recentRequests = userRequests.filter(timestamp => now - timestamp < this.windowMs);
        
        // Update the user's request history
        this.requests.set(identifier, recentRequests);
        
        const result = {
            allowed: recentRequests.length < this.maxRequests,
            remaining: Math.max(0, this.maxRequests - recentRequests.length),
            resetTime: now + this.windowMs,
            retryAfter: recentRequests.length >= this.maxRequests ? 
                Math.ceil((recentRequests[0] + this.windowMs - now) / 1000) : 0
        };
        
        if (result.allowed) {
            recentRequests.push(now);
            this.requests.set(identifier, recentRequests);
        }
        
        return result;
    }
    
    /**
     * Reset rate limit for a specific identifier
     * @param {string} identifier - Unique identifier to reset
     */
    reset(identifier) {
        this.requests.delete(identifier);
    }
    
    /**
     * Clean up old entries to prevent memory leaks
     */
    cleanup() {
        const now = Date.now();
        for (const [identifier, requests] of this.requests.entries()) {
            const recentRequests = requests.filter(timestamp => now - timestamp < this.windowMs);
            if (recentRequests.length === 0) {
                this.requests.delete(identifier);
            } else {
                this.requests.set(identifier, recentRequests);
            }
        }
    }
}

export {
    isValidDiscordId,
    isValidGuildId,
    sanitizeUserInput,
    validateSecureInput,
    RateLimiter
};