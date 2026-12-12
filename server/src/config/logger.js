const fs = require('fs');
const path = require('path');
const winston = require('winston');
const CONFIG = require('./index');

// Create log directory
if (!fs.existsSync(CONFIG.LOGS.DIR)) {
  fs.mkdirSync(CONFIG.LOGS.DIR);
}

const MAX_STRING = 2000;

/**
 * JSON for log metadata that never throws. An axios error carries its request,
 * socket and agent, which point back at each other; JSON.stringify would throw
 * on them, and the throw would replace the error that was being logged.
 * Those internals are dropped, a response is cut down to status and body,
 * long strings are shortened, and any other cycle becomes "[Circular]".
 */
function safeStringify(value) {
  const seen = new WeakSet();
  try {
    return JSON.stringify(value, (key, v) => {
      if (key === 'config' || key === 'request' || key === 'agent' || key === 'socket' || key === '_httpMessage') return undefined;
      if (key === 'response' && v && typeof v === 'object' && 'status' in v) {
        return { status: v.status, statusText: v.statusText, data: v.data };
      }
      if (typeof v === 'string' && v.length > MAX_STRING) return v.slice(0, MAX_STRING) + '...[truncated]';
      if (v && typeof v === 'object') {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    });
  } catch (e) {
    return `[unserializable metadata: ${e.message}]`;
  }
}

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let logMessage = `${timestamp} [${level.toUpperCase()}]: ${message}`;
    // If there are additional metadata, stringify them
    const metaKeys = Object.keys(meta).filter(key => key !== 'timestamp' && key !== 'level' && key !== 'message' && key !== 'splat');
    if (metaKeys.length > 0) {
      const metaObj = {};
      metaKeys.forEach(key => {
        metaObj[key] = meta[key];
      });
      logMessage += ' ' + safeStringify(metaObj);
    }
    return logMessage;
  })
);

const serverLogger = winston.createLogger({ 
  format: logFormat, 
  transports: [
    new winston.transports.File({ filename: path.join(CONFIG.LOGS.DIR, CONFIG.LOGS.SERVER), level: 'info' })
  ]
});

const apiCreateLogger = winston.createLogger({ 
  format: logFormat, 
  transports: [
    new winston.transports.File({ filename: path.join(CONFIG.LOGS.DIR, CONFIG.LOGS.API_CREATE), level: 'info' })
  ]
});

// In development environment, also output to console
if (process.env.NODE_ENV !== 'production') {
  serverLogger.add(new winston.transports.Console());
  apiCreateLogger.add(new winston.transports.Console());
}

module.exports = {
  serverLogger,
  apiCreateLogger
}; 
