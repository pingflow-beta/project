const BaseWorker = require('./BaseWorker');
const { CAMPAIGN_QUEUE_NAME } = require('../queues/campaignQueue');
const { MESSAGE_QUEUE_NAME } = require('../queues/messageQueue');

// ═════════════════════════════════════════════════════════════════════════════
// WORKER SUBCLASS STUBS (With placeholder processors for Phase B)
// ═════════════════════════════════════════════════════════════════════════════

const CampaignWorker = require('./CampaignWorker');

const MessageWorker = require('./MessageWorker');

// ═════════════════════════════════════════════════════════════════════════════
// WORKER MANAGER SINGLETON
// ═════════════════════════════════════════════════════════════════════════════

class WorkerManager {
  constructor() {
    this.workers = new Map();
    this.isInitialized = false;
  }

  /**
   * Initialize and boot up all worker singletons.
   */
  initialize() {
    if (this.isInitialized) {
      console.warn('⚠️ WorkerManager has already been initialized.');
      return;
    }

    console.log('📦 [WorkerManager] Initializing workers...');

    // 1. Create singleton worker instances
    const campaignWorker = new CampaignWorker();
    const messageWorker = new MessageWorker();

    // 2. Register in the local Map
    this.workers.set('campaign', campaignWorker);
    this.workers.set('message', messageWorker);

    // 3. Boot workers up
    campaignWorker.start();
    messageWorker.start();

    this.isInitialized = true;
    console.log('✅ [WorkerManager] All workers booted successfully.');
  }

  /**
   * Gracefully close all workers in a strict, safe order.
   *
   * Shutdown sequencing rule:
   *   1. Stop CampaignWorker first: prevents any new contacts from being enqueued
   *      into the message queue.
   *   2. Stop MessageWorker second: allows in-flight sends to finish gracefully.
   */
  async shutdownAll() {
    if (!this.isInitialized) {
      console.log('ℹ️ WorkerManager not initialized, skipping shutdown.');
      return;
    }

    console.log('⚠️ [WorkerManager] Initiating shutdown sequence for all workers...');

    // Step 1: Close Campaign Coordinator
    const campaignWorker = this.workers.get('campaign');
    if (campaignWorker) {
      try {
        await campaignWorker.close();
      } catch (err) {
        console.error('❌ Error shutting down campaign worker:', err.message);
      }
    }

    // Step 2: Close Message Dispatcher
    const messageWorker = this.workers.get('message');
    if (messageWorker) {
      try {
        await messageWorker.close();
      } catch (err) {
        console.error('❌ Error shutting down message worker:', err.message);
      }
    }

    this.workers.clear();
    this.isInitialized = false;
    console.log('🟢 [WorkerManager] Shutdown sequence finished.');
  }

  /**
   * Health and metrics monitoring summary for dashboards or health checks.
   */
  getHealthReport() {
    const report = [];
    for (const [key, worker] of this.workers.entries()) {
      report.push({
        id: key,
        ...worker.getHealth(),
      });
    }
    return {
      isInitialized: this.isInitialized,
      workers: report,
    };
  }
}

// Export singleton instance
module.exports = new WorkerManager();
