/**
 * Structured logger utility with different log levels
 * Provides consistent logging format across the application
 */

/**
 * Log levels for filtering and categorization
 */
const LOG_LEVELS = {
    DEBUG: 0,
    INFO: 1,
    WARN: 2,
    ERROR: 3
};

/**
 * Current log level (can be configured via environment)
 */
const CURRENT_LOG_LEVEL = LOG_LEVELS[process.env.LOG_LEVEL?.toUpperCase()] ?? LOG_LEVELS.INFO;

/**
 * Formats a log message with timestamp and metadata
 * @param {string} level - Log level
 * @param {string} message - Log message
 * @param {object} metadata - Additional metadata
 * @returns {string} Formatted log message
 */
function formatLogMessage(level, message, metadata = {}) {
    const timestamp = new Date().toISOString();
    const metadataStr = Object.keys(metadata).length > 0 ? ` | ${JSON.stringify(metadata)}` : '';
    return `[${timestamp}] [${level}] ${message}${metadataStr}`;
}

/**
 * Generic log function
 * @param {number} level - Numeric log level
 * @param {string} levelName - Log level name
 * @param {string} message - Log message
 * @param {object|Error} metadataOrError - Metadata object or Error instance
 */
function log(level, levelName, message, metadataOrError = {}) {
    if (level < CURRENT_LOG_LEVEL) {
        return;
    }

    let metadata = {};
    
    // Handle Error objects specially
    if (metadataOrError instanceof Error) {
        metadata = {
            error: metadataOrError.message,
            stack: metadataOrError.stack
        };
    } else if (typeof metadataOrError === 'object' && metadataOrError !== null) {
        metadata = metadataOrError;
    }

    const formattedMessage = formatLogMessage(levelName, message, metadata);
    
    // Use appropriate console method based on level
    switch (level) {
        case LOG_LEVELS.ERROR:
            console.error(formattedMessage);
            break;
        case LOG_LEVELS.WARN:
            console.warn(formattedMessage);
            break;
        case LOG_LEVELS.DEBUG:
            console.debug(formattedMessage);
            break;
        default:
            console.log(formattedMessage);
    }
}

/**
 * Metrics tracking for operational monitoring
 */
const metrics = {
    commandUsage: new Map(),
    apiCalls: {
        total: 0,
        successful: 0,
        failed: 0,
        lastReset: Date.now()
    },
    responseTimeStats: {
        samples: [],
        maxSamples: 100 // Keep last 100 response times
    }
};

/**
 * Logger object with different log level methods and metrics tracking
 */
const logger = {
    /**
     * Log debug information
     * @param {string} message - Debug message
     * @param {object} metadata - Additional metadata
     */
    debug(message, metadata = {}) {
        log(LOG_LEVELS.DEBUG, 'DEBUG', message, metadata);
    },

    /**
     * Log informational messages
     * @param {string} message - Info message
     * @param {object} metadata - Additional metadata
     */
    info(message, metadata = {}) {
        log(LOG_LEVELS.INFO, 'INFO', message, metadata);
    },

    /**
     * Log warning messages
     * @param {string} message - Warning message
     * @param {object} metadata - Additional metadata
     */
    warn(message, metadata = {}) {
        log(LOG_LEVELS.WARN, 'WARN', message, metadata);
    },

    /**
     * Log error messages
     * @param {string} message - Error message
     * @param {Error|object} errorOrMetadata - Error object or metadata
     */
    error(message, errorOrMetadata = {}) {
        log(LOG_LEVELS.ERROR, 'ERROR', message, errorOrMetadata);
    },

    /**
     * Track command usage statistics
     * @param {string} commandName - Name of the command
     * @param {string} userId - User ID who executed the command
     * @param {string} guildId - Guild ID where command was executed
     * @param {number} responseTime - Response time in milliseconds
     * @param {boolean} success - Whether the command executed successfully
     */
    logCommandUsage(commandName, userId, guildId, responseTime, success = true) {
        const timestamp = new Date().toISOString();
        
        // Update command usage statistics
        if (!metrics.commandUsage.has(commandName)) {
            metrics.commandUsage.set(commandName, {
                totalUses: 0,
                successfulUses: 0,
                failedUses: 0,
                averageResponseTime: 0,
                responseTimes: []
            });
        }
        
        const commandStats = metrics.commandUsage.get(commandName);
        commandStats.totalUses++;
        
        if (success) {
            commandStats.successfulUses++;
        } else {
            commandStats.failedUses++;
        }
        
        // Track response time
        if (responseTime > 0) {
            commandStats.responseTimes.push(responseTime);
            // Keep only last 50 response times per command
            if (commandStats.responseTimes.length > 50) {
                commandStats.responseTimes.shift();
            }
            
            // Calculate average response time
            commandStats.averageResponseTime = 
                commandStats.responseTimes.reduce((sum, time) => sum + time, 0) / 
                commandStats.responseTimes.length;
        }
        
        // Log the command usage
        this.info('Command executed', {
            commandName,
            userId,
            guildId,
            responseTime,
            success,
            timestamp,
            totalUses: commandStats.totalUses,
            successRate: (commandStats.successfulUses / commandStats.totalUses * 100).toFixed(2) + '%'
        });
    },

    /**
     * Track API call statistics
     * @param {string} apiName - Name of the API (e.g., 'gemini', 'discord')
     * @param {string} operation - API operation (e.g., 'generateResponse', 'sendMessage')
     * @param {boolean} success - Whether the API call was successful
     * @param {number} responseTime - Response time in milliseconds
     * @param {object} additionalMetadata - Additional metadata to log
     */
    logApiCall(apiName, operation, success, responseTime, additionalMetadata = {}) {
        const timestamp = new Date().toISOString();
        
        // Update API call statistics
        metrics.apiCalls.total++;
        if (success) {
            metrics.apiCalls.successful++;
        } else {
            metrics.apiCalls.failed++;
        }
        
        // Track response time
        if (responseTime > 0) {
            metrics.responseTimeStats.samples.push({
                api: apiName,
                operation,
                responseTime,
                timestamp
            });
            
            // Keep only the most recent samples
            if (metrics.responseTimeStats.samples.length > metrics.responseTimeStats.maxSamples) {
                metrics.responseTimeStats.samples.shift();
            }
        }
        
        const successRate = (metrics.apiCalls.successful / metrics.apiCalls.total * 100).toFixed(2);
        
        // Log the API call
        const logLevel = success ? 'info' : 'warn';
        this[logLevel](`API call ${success ? 'completed' : 'failed'}`, {
            apiName,
            operation,
            success,
            responseTime,
            timestamp,
            totalApiCalls: metrics.apiCalls.total,
            successRate: successRate + '%',
            ...additionalMetadata
        });
    },

    /**
     * Log performance metrics summary
     */
    logPerformanceMetrics() {
        const now = Date.now();
        const timeSinceReset = now - metrics.apiCalls.lastReset;
        const hoursElapsed = timeSinceReset / (1000 * 60 * 60);
        
        // Calculate average response times by API
        const apiResponseTimes = {};
        metrics.responseTimeStats.samples.forEach(sample => {
            if (!apiResponseTimes[sample.api]) {
                apiResponseTimes[sample.api] = [];
            }
            apiResponseTimes[sample.api].push(sample.responseTime);
        });
        
        const avgResponseTimes = {};
        Object.keys(apiResponseTimes).forEach(api => {
            const times = apiResponseTimes[api];
            avgResponseTimes[api] = {
                average: (times.reduce((sum, time) => sum + time, 0) / times.length).toFixed(2),
                min: Math.min(...times),
                max: Math.max(...times),
                samples: times.length
            };
        });
        
        // Log comprehensive performance summary
        this.info('Performance metrics summary', {
            uptime: hoursElapsed.toFixed(2) + ' hours',
            apiCalls: {
                total: metrics.apiCalls.total,
                successful: metrics.apiCalls.successful,
                failed: metrics.apiCalls.failed,
                successRate: (metrics.apiCalls.successful / Math.max(metrics.apiCalls.total, 1) * 100).toFixed(2) + '%'
            },
            commandUsage: Object.fromEntries(metrics.commandUsage),
            responseTimeStats: avgResponseTimes,
            timestamp: new Date().toISOString()
        });
    },

    /**
     * Reset metrics (useful for periodic reporting)
     */
    resetMetrics() {
        metrics.commandUsage.clear();
        metrics.apiCalls = {
            total: 0,
            successful: 0,
            failed: 0,
            lastReset: Date.now()
        };
        metrics.responseTimeStats.samples = [];
        
        this.info('Metrics reset', {
            timestamp: new Date().toISOString()
        });
    },

    /**
     * Get current metrics snapshot
     * @returns {object} Current metrics data
     */
    getMetrics() {
        return {
            commandUsage: Object.fromEntries(metrics.commandUsage),
            apiCalls: { ...metrics.apiCalls },
            responseTimeStats: { ...metrics.responseTimeStats }
        };
    }
};

export { logger, LOG_LEVELS };