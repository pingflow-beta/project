const Redis = require('ioredis');

// ─────────────────────────────────────────────────────────────────────────────
// REDIS SINGLETON CONNECTIONS
//
// BullMQ requires SEPARATE connection instances for Queue producers and Worker
// consumers. Workers open a blocking connection (BRPOP) that cannot be shared
// with non-blocking Queue operations.
//
// This module exports two lazy-initialized connection factories:
//   - getQueueConnection()  → used by Queue instances (producers)
//   - getWorkerConnection() → used by Worker instances (consumers)
//
// Both use the same Redis server but are distinct TCP connections.
// ─────────────────────────────────────────────────────────────────────────────

const REDIS_CONFIG = {
  host:     process.env.REDIS_HOST     || '127.0.0.1',
  port:     parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
  db:       parseInt(process.env.REDIS_DB || '0', 10),
  maxRetriesPerRequest: null,

  // TLS for production Redis services (Redis Cloud, Upstash, etc.)
  tls: process.env.REDIS_TLS === 'true' ? {} : undefined,

  // Connection timeouts
  connectTimeout: 10000,
  commandTimeout: 5000,

  // Reconnect strategy: exponential backoff, max 20 retries (~2 minutes total)
  retryStrategy(times) {
    if (times > 20) {
      console.error(`❌ Redis: connection failed after ${times} retries. Giving up.`);
      return null; // Stop retrying
    }
    const delay = Math.min(times * 500, 5000);
    console.warn(`⚠️ Redis: reconnect attempt ${times} in ${delay}ms...`);
    return delay;
  },

  // Prevent ioredis from throwing on disconnect — queue operations buffer instead
  enableOfflineQueue: true,

  // Lazy connect — don't connect until first command (faster startup)
  lazyConnect: false,
};

// ─────────────────────────────────────────────────────────────────────────────
// Connection Instances (module-level singletons)
// ─────────────────────────────────────────────────────────────────────────────

let _queueConnection  = null;
let _workerConnection = null;

/**
 * Returns the shared Redis connection for Queue producers.
 * All Queue instances (campaignQueue, messageQueue) share this connection.
 * @returns {import('ioredis').Redis}
 */
function getQueueConnection() {
  if (!_queueConnection) {
    _queueConnection = new Redis(REDIS_CONFIG);
    _attachListeners(_queueConnection, 'queue-conn');
  }
  return _queueConnection;
}

/**
 * Returns the shared Redis connection for Worker consumers.
 * Worker instances require a dedicated connection (blocking commands).
 * @returns {import('ioredis').Redis}
 */
function getWorkerConnection() {
  if (!_workerConnection) {
    // Workers use blocking commands (BRPOP) which can block indefinitely.
    // We MUST disable commandTimeout for the worker connection to prevent timeout crashes.
    const workerConfig = { ...REDIS_CONFIG, commandTimeout: undefined };
    _workerConnection = new Redis(workerConfig);
    _attachListeners(_workerConnection, 'worker-conn');
  }
  return _workerConnection;
}

/**
 * Attach standard lifecycle event listeners to a Redis connection.
 * @param {import('ioredis').Redis} conn
 * @param {string} label - Human-readable label for log messages
 */
function _attachListeners(conn, label) {
  conn.on('connect',   () => console.log(`✅ Redis [${label}]: connected`));
  conn.on('ready',     () => console.log(`🟢 Redis [${label}]: ready`));
  conn.on('error',  err => console.error(`❌ Redis [${label}]: error —`, err.message));
  conn.on('close',     () => console.warn(`🔴 Redis [${label}]: connection closed`));
  conn.on('reconnecting', () => console.warn(`🔄 Redis [${label}]: reconnecting...`));
}

/**
 * Gracefully close all Redis connections.
 * Call during process shutdown (SIGTERM handler).
 * @returns {Promise<void>}
 */
async function closeAllConnections() {
  const closers = [];
  if (_queueConnection)  closers.push(_queueConnection.quit());
  if (_workerConnection) closers.push(_workerConnection.quit());
  await Promise.allSettled(closers);
  console.log('🔴 Redis: all connections closed.');
}

module.exports = {
  getQueueConnection,
  getWorkerConnection,
  closeAllConnections,
};
