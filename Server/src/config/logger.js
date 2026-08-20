'use strict';

const { createLogger, format, transports } = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const path = require('path');

const LOG_DIR = path.join(__dirname, '../../logs');

const logger = createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: format.combine(
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    format.errors({ stack: true }),
    format.json()
  ),
  defaultMeta: { service: 'volnexis-server' },
  transports: [

    // Console — human readable in dev
    new transports.Console({
      format: format.combine(
        format.colorize(),
        format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length && meta.service !== 'volnexis-server'
            ? ' ' + JSON.stringify(meta)
            : '';
          return `${timestamp} [${level}] ${message}${metaStr}`;
        })
      ),
    }),

    // Daily rotating file — info and above
    new DailyRotateFile({
      dirname:       LOG_DIR,
      filename:      'volnexis-%DATE%.log',
      datePattern:   'YYYY-MM-DD',
      zippedArchive: true,
      maxSize:       '20m',
      maxFiles:      '14d',
      level:         'info',
    }),

    // Separate error log
    new DailyRotateFile({
      dirname:       LOG_DIR,
      filename:      'volnexis-error-%DATE%.log',
      datePattern:   'YYYY-MM-DD',
      zippedArchive: true,
      maxSize:       '20m',
      maxFiles:      '30d',
      level:         'error',
    }),
  ],
});

module.exports = logger;
