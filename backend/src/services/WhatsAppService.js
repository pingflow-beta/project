const { Client, LocalAuth } = require('whatsapp-web.js');
const fs = require('fs');
const path = require('path');

const sessionBus = require('../lib/sessionBus');
const ProfileRepository = require('../repositories/ProfileRepository');
const SessionRepository = require('../repositories/SessionRepository');

const SESSIONS_DIR = path.join(__dirname, '../../sessions');
const AUTOLOAD_CONCURRENCY = 2;
const AUTOLOAD_DELAY_MS = 8000;
const DESTROY_TIMEOUT_MS = 10000;

/**
 * WhatsAppService
 *
 * The single owner of all Puppeteer browser instances.
 * All WhatsApp lifecycle operations MUST go through this service.
 *
 * NEVER import SocketManager here — use sessionBus to emit events instead.
 */
class WhatsAppService {
  constructor() {
    /**
     * Active client map: sessionId → whatsapp-web.js Client instance
     * @type {Map<string, import('whatsapp-web.js').Client>}
     */
    this.clients = new Map();

    /**
     * Init lock set: prevents duplicate browser spawns for the same sessionId.
     * Acquired synchronously before any async work begins.
     * @type {Set<string>}
     */
    this.initLocks = new Set();
  }

  // ─────────────────────────────────────────────────────────────
  // Public API
  // ─────────────────────────────────────────────────────────────

  /**
   * Get a live WhatsApp client by session ID.
   * @param {string} sessionId
   * @returns {import('whatsapp-web.js').Client | undefined}
   */
  getClient(sessionId) {
    return this.clients.get(sessionId);
  }

  /**
   * Check whether a session has a fully initialized, ready client.
   * @param {string} sessionId
   * @returns {boolean}
   */
  isReady(sessionId) {
    const client = this.clients.get(sessionId);
    return !!(client && client.info);
  }

  /**
   * Get all in-memory session summaries for a given Clerk profile ID prefix.
   * @param {string} profileId - Clerk user ID
   * @returns {Array<{sessionId: string, phone: string|null, status: string}>}
   */
  getSessionsForProfile(profileId) {
    const result = [];
    for (const [sid, client] of this.clients.entries()) {
      if (sid.startsWith(profileId)) {
        result.push({
          sessionId: sid,
          phone: client.info?.wid?.user || null,
          status: client.info ? 'connected' : 'linking'
        });
      }
    }
    return result;
  }

  /**
   * Initialize a WhatsApp client for the given session.
   *
   * Race-condition safe: Uses initLocks to prevent duplicate concurrent spawns
   * for the same sessionId. Safe because Node.js is single-threaded — the lock
   * is acquired synchronously before any async operation begins.
   *
   * @param {string} profileId - Clerk user ID
   * @param {string} sessionId - Unique session key
   * @returns {Promise<void>}
   */
  async initClient(profileId, sessionId) {
    // ── Phase 1: Atomic double-check guard ──────────────────────
    if (this.clients.has(sessionId)) {
      // Client already initialized — emit ready event if applicable
      const client = this.clients.get(sessionId);
      if (client && client.info) {
        sessionBus.emit('session:ready', {
          profileId,
          sessionId,
          phone: client.info.wid.user
        });
      }
      return;
    }

    if (this.initLocks.has(sessionId)) {
      console.log(`⏳ [${sessionId}] Init already in progress, skipping duplicate spawn.`);
      return;
    }

    // ── Phase 2: Acquire lock (synchronous — safe) ───────────────
    this.initLocks.add(sessionId);
    console.log(`🚀 [${sessionId}] Initializing WhatsApp client for profile: ${profileId}`);

    // Update DB to 'linking' state
    try {
      await this._updateStatus(profileId, sessionId, 'linking');
    } catch (err) {
      // Non-fatal: DB update failure should not prevent browser init
      console.error(`[${sessionId}] DB status update to 'linking' failed:`, err.message);
    }

    let client;
    try {
      // ── Phase 3: Construct client (safe inside lock) ─────────────
      client = new Client({
        authStrategy: new LocalAuth({
          clientId: sessionId,
          dataPath: SESSIONS_DIR
        }),
        puppeteer: {
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu'
          ]
        },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      });

      // Write to map BEFORE registering events and before initialize()
      // This ensures any concurrent check_sessions calls see a client immediately
      this.clients.set(sessionId, client);

      // ── Phase 4: Register lifecycle events ──────────────────────
      this._registerClientEvents(client, profileId, sessionId);

      // ── Phase 5: Start browser (async — lock still held) ─────────
      await client.initialize();

    } catch (err) {
      console.error(`💥 [${sessionId}] Client initialization failed:`, err.message);
      // Clean up on failure
      this.clients.delete(sessionId);
      sessionBus.emit('session:error', {
        profileId,
        sessionId,
        message: err.message
      });
    } finally {
      // ── Always release lock ──────────────────────────────────────
      this.initLocks.delete(sessionId);
    }
  }

  /**
   * Gracefully destroy a WhatsApp client and clean up all associated resources.
   *
   * Ordered teardown sequence:
   *   1. Remove from clients map (prevents new campaign starts using this client)
   *   2. Call client.logout() + client.destroy() with timeout guard
   *   3. Delete session directory from filesystem (after browser releases file locks)
   *   4. Update DB to 'disconnected'
   *   5. Emit disconnected event on sessionBus
   *
   * @param {string} profileId - Clerk user ID
   * @param {string} sessionId - Session key to destroy
   * @returns {Promise<void>}
   */
  async destroyClient(profileId, sessionId) {
    console.log(`🚪 [${sessionId}] Destroying client for profile: ${profileId}`);

    // Step 1: Remove from map immediately (blocks new campaign starts)
    const client = this.clients.get(sessionId);
    this.clients.delete(sessionId);

    // Step 2: Graceful browser teardown with timeout guard
    if (client) {
      try {
        await Promise.race([
          (async () => {
            try { await client.logout(); } catch (_) {}
            try { await client.destroy(); } catch (_) {}
          })(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('destroy timeout')), DESTROY_TIMEOUT_MS)
          )
        ]);
        console.log(`✅ [${sessionId}] Browser destroyed cleanly.`);
      } catch (err) {
        console.warn(`⚠️ [${sessionId}] Browser destroy timed out or errored:`, err.message);
        // Continue cleanup regardless — zombie prevention is best-effort
      }
    }

    // Step 3: Delete session directory AFTER browser has released file locks
    await this._deleteSessionDir(sessionId);

    // Step 4: Update DB status
    try {
      await SessionRepository.deleteSessionByName(sessionId);
    } catch (err) {
      console.error(`[${sessionId}] DB delete failed:`, err.message);
    }

    // Step 5: Emit disconnected event for SocketManager to relay
    sessionBus.emit('session:disconnected', { profileId, sessionId });
  }

  /**
   * Auto-load all previously connected sessions on server startup.
   * Throttled to AUTOLOAD_CONCURRENCY concurrent spawns with AUTOLOAD_DELAY_MS between batches.
   * @returns {Promise<void>}
   */
  async autoLoadSessions() {
    console.log('🔄 Auto-loading connected sessions from DB...');
    let dbSessions = [];
    try {
      dbSessions = await SessionRepository.getConnectedSessions();
    } catch (err) {
      console.error('❌ Failed to fetch sessions for autoload:', err.message);
      return;
    }

    if (!dbSessions || dbSessions.length === 0) {
      console.log('ℹ️ No connected sessions to auto-load.');
      await this._cleanupOrphanedDirs(new Set());
      return;
    }

    const connectedNames = new Set(dbSessions.map(s => s.session_name));

    // Clean up orphaned session directories that are NOT in the DB
    await this._cleanupOrphanedDirs(connectedNames);

    // Filter to sessions that actually have a local directory
    const toLoad = dbSessions.filter(s => {
      const dirPath = path.join(SESSIONS_DIR, `session-${s.session_name}`);
      return fs.existsSync(dirPath);
    });

    if (toLoad.length === 0) {
      console.log('ℹ️ No session directories found on disk. Skipping auto-load.');
      return;
    }

    console.log(`🚀 Auto-loading ${toLoad.length} session(s) in batches of ${AUTOLOAD_CONCURRENCY}...`);

    // Process in throttled batches
    for (let i = 0; i < toLoad.length; i += AUTOLOAD_CONCURRENCY) {
      const batch = toLoad.slice(i, i + AUTOLOAD_CONCURRENCY);

      await Promise.all(batch.map(s => {
        // Derive profileId from session_name convention (user_<clerkId>_<timestamp>)
        // The profileId stored in session_name is the Clerk user ID prefix
        const profileId = s.profile_clerk_id || s.session_name.split('_').slice(0, -1).join('_');
        return this.initClient(profileId, s.session_name).catch(err => {
          console.error(`❌ Failed to auto-load session ${s.session_name}:`, err.message);
        });
      }));

      // Wait between batches (not after the last batch)
      if (i + AUTOLOAD_CONCURRENCY < toLoad.length) {
        console.log(`⏳ Waiting ${AUTOLOAD_DELAY_MS / 1000}s before next autoload batch...`);
        await this._sleep(AUTOLOAD_DELAY_MS);
      }
    }

    console.log('✅ Auto-load complete.');
  }

  // ─────────────────────────────────────────────────────────────
  // Private Helpers
  // ─────────────────────────────────────────────────────────────

  /**
   * Register all Puppeteer lifecycle event handlers for a client.
   * All events are relayed via sessionBus — no direct io access here.
   * @param {import('whatsapp-web.js').Client} client
   * @param {string} profileId
   * @param {string} sessionId
   */
  _registerClientEvents(client, profileId, sessionId) {
    client.on('qr', (qr) => {
      console.log(`📱 [${sessionId}] QR Code generated.`);
      sessionBus.emit('session:qr', { profileId, sessionId, qr });
    });

    client.on('ready', async () => {
      console.log(`✅ [${sessionId}] WhatsApp client ready.`);
      // Small delay to allow WhatsApp Web to fully stabilize
      await this._sleep(3000);
      const phone = client.info?.wid?.user;
      if (phone) {
        try {
          await this._updateStatus(profileId, sessionId, 'connected', phone);
        } catch (err) {
          console.error(`[${sessionId}] DB ready status update failed:`, err.message);
        }
        sessionBus.emit('session:ready', { profileId, sessionId, phone });
      }
    });

    client.on('auth_failure', async (msg) => {
      console.error(`❌ [${sessionId}] Auth failure:`, msg);
      this.clients.delete(sessionId);
      try {
        await this._updateStatus(profileId, sessionId, 'disconnected');
        const ReputationEngine = require('./ReputationEngine');
        await ReputationEngine.recordDisconnect(sessionId, profileId).catch(() => {});
      } catch (err) {
        console.error(`[${sessionId}] DB auth_failure status update failed:`, err.message);
      }
      sessionBus.emit('session:auth_failure', {
        profileId,
        sessionId,
        message: 'Authentication Failed. Please re-scan the QR code.'
      });
    });

    client.on('disconnected', async (reason) => {
      console.log(`🔌 [${sessionId}] Disconnected: ${reason}`);
      this.clients.delete(sessionId);
      try {
        await this._updateStatus(profileId, sessionId, 'disconnected');
        const ReputationEngine = require('./ReputationEngine');
        await ReputationEngine.recordDisconnect(sessionId, profileId).catch(() => {});
      } catch (err) {
        console.error(`[${sessionId}] DB disconnect status update failed:`, err.message);
      }
      sessionBus.emit('session:disconnected', { profileId, sessionId });
    });
  }

  /**
   * Update session status in DB via repositories.
   * @param {string} profileId - Clerk ID
   * @param {string} sessionId
   * @param {string} status
   * @param {string|null} phoneNumber
   */
  async _updateStatus(profileId, sessionId, status, phoneNumber = null) {
    const profile = await ProfileRepository.getOrCreateProfile(profileId, 50);
    if (!profile) {
      throw new Error(`Cannot resolve profile for clerk_id: ${profileId}`);
    }
    await SessionRepository.upsertSession(profile.id, sessionId, status, phoneNumber);
  }

  /**
   * Delete the local session directory for a given sessionId.
   * Safe to call even if the directory does not exist.
   * @param {string} sessionId
   */
  async _deleteSessionDir(sessionId) {
    const sessionDir = path.join(SESSIONS_DIR, `session-${sessionId}`);
    if (fs.existsSync(sessionDir)) {
      try {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        console.log(`🧹 [${sessionId}] Session directory deleted from disk.`);
      } catch (err) {
        console.error(`⚠️ [${sessionId}] Failed to delete session dir:`, err.message);
      }
    }
  }

  /**
   * Delete orphaned session directories not present in DB connected set.
   * @param {Set<string>} connectedNames
   */
  async _cleanupOrphanedDirs(connectedNames) {
    if (!fs.existsSync(SESSIONS_DIR)) return;
    const folders = fs.readdirSync(SESSIONS_DIR);
    for (const folder of folders) {
      if (!folder.startsWith('session-')) continue;
      const sessionId = folder.replace('session-', '');
      if (!connectedNames.has(sessionId)) {
        console.log(`🧹 Cleaning up orphaned session dir: ${folder}`);
        try {
          fs.rmSync(path.join(SESSIONS_DIR, folder), { recursive: true, force: true });
        } catch (err) {
          console.error(`Failed to clean up ${folder}:`, err.message);
        }
      }
    }
  }

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Export as a singleton — Node module caching guarantees one instance
module.exports = new WhatsAppService();
