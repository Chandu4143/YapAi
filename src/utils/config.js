import dotenv from 'dotenv';
import { logger } from './logger.js';

// Load environment variables from .env file
dotenv.config();

/**
 * Configuration object containing all required environment variables
 */
const config = {
    DISCORD_TOKEN: process.env.DISCORD_TOKEN,
    CLIENT_ID: process.env.CLIENT_ID,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY
};

/**
 * Validates that all required environment variables are present and not placeholder values
 * @returns {boolean} True if all required variables are present and valid
 */
function validateConfig() {
    const requiredVars = ['DISCORD_TOKEN', 'CLIENT_ID', 'GEMINI_API_KEY'];
    const missingVars = [];
    const placeholderVars = [];

    // Placeholder values that indicate the variable needs to be set
    const placeholderPatterns = [
        'your_discord_bot_token_here',
        'your_discord_application_client_id_here', 
        'your_gemini_api_key_here',
        'placeholder',
        'change_me',
        'your_',
        'replace_'
    ];

    for (const varName of requiredVars) {
        const value = config[varName];
        
        if (!value) {
            missingVars.push(varName);
        } else {
            // Check if the value is a placeholder
            const isPlaceholder = placeholderPatterns.some(pattern => 
                value.toLowerCase().includes(pattern.toLowerCase())
            );
            
            if (isPlaceholder) {
                placeholderVars.push(varName);
            }
        }
    }

    if (missingVars.length > 0) {
        logger.error(`Missing required environment variables: ${missingVars.join(', ')}`);
        logger.error('Please check your .env file and ensure all required variables are set');
        return false;
    }

    if (placeholderVars.length > 0) {
        logger.error(`Environment variables contain placeholder values: ${placeholderVars.join(', ')}`);
        logger.error('Please replace placeholder values in your .env file with actual API keys and tokens');
        return false;
    }

    logger.info('All required environment variables are present and valid');
    return true;
}

/**
 * Loads and validates configuration
 * @returns {object} Configuration object if valid, null if invalid
 */
function loadConfig() {
    if (!validateConfig()) {
        return null;
    }
    
    logger.info('Configuration loaded successfully');
    return config;
}

export { config, validateConfig, loadConfig };