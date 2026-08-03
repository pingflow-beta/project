const { EventEmitter } = require('events');

/**
 * Shared event bus for WhatsApp session lifecycle events.
 *
 * WhatsAppService EMITS these events.
 * SocketManager LISTENS to these events and relays them to WebSocket clients.
 *
 * This decouples browser lifecycle from WebSocket I/O without circular imports.
 *
 * Events:
 *   'session:qr'           { profileId, sessionId, qr }
 *   'session:ready'        { profileId, sessionId, phone }
 *   'session:auth_failure' { profileId, sessionId, message }
 *   'session:disconnected' { profileId, sessionId }
 *   'session:error'        { profileId, sessionId, message }
 */
const sessionBus = new EventEmitter();

// Increase max listeners to avoid memory leak warnings in multi-session environments
sessionBus.setMaxListeners(50);

module.exports = sessionBus;
