const { Worker } = require('bullmq');
const { getWorkerConnection } = require('../config/redis');

/**
 * BaseWorker
 *
 * A reusable foundation class for all BullMQ Workers in the PingFlow platform.
 * Provides unified event logging, standard lifecycle handling, default worker configurations,
 * and robust hooks for subclasses to implement their own custom logic.
 */
class BaseWorker {
  /**
   * @param {string} queueName - Name of the queue this worker consumes
   * @param {Function} processor - Job processor function (async job => result)
   * @param {object} [options] - Custom BullMQ Worker options
   */
  constructor(queueName, processor, options = {}) {
    if (!queueName) throw new Error('Queue name must be specified');
    if (!processor) throw new Error('Processor function must be specified');

    this.queueName = queueName;
    this.processor = processor;
    this.workerName = this.constructor.name;
    this.status = 'idle';

    // Default configuration optimized for durability & reliability
    this.options = {
      connection: getWorkerConnection(),
      concurrency: options.concurrency || 1,
      
      // Lock duration strategy: 30s lock duration renewed every 15s.
      // If a worker crashes, the lock will naturally expire in 30s so
      // stalled job recovery can safely reclaim and retry the job.
      lockDuration: options.lockDuration || 30000,
      lockRenewTime: options.lockRenewTime || 15000,

      // Stalled jobs options
      stalledInterval: options.stalledInterval || 30000,
      maxStalledCount: options.maxStalledCount || 1,

      ...options,
    };

    this.worker = null;
  }

  /**
   * Initialize and start the BullMQ worker.
   */
  start() {
    if (this.worker) {
      console.warn(`[${this.workerName}] Worker is already running.`);
      return;
    }

    console.log(`🚀 [${this.workerName}] Starting worker for queue: "${this.queueName}"...`);
    this.status = 'starting';

    this.worker = new Worker(this.queueName, this.processor, this.options);
    this.status = 'running';

    this._bindEvents();
    console.log(`✅ [${this.workerName}] Worker running successfully (concurrency: ${this.options.concurrency}).`);
  }

  /**
   * Gracefully close and stop the worker.
   * Ensures in-flight jobs are allowed to complete and locks are cleared correctly.
   * @returns {Promise<void>}
   */
  async close() {
    if (!this.worker) {
      this.status = 'closed';
      return;
    }

    console.log(`⚠️ [${this.workerName}] Initiating graceful shutdown...`);
    this.status = 'closing';

    try {
      // Tells BullMQ to stop accepting new jobs and wait for active ones to finish.
      // By default, waits up to 5000ms, or until active jobs complete.
      await this.worker.close();
      this.status = 'closed';
      console.log(`🟢 [${this.workerName}] Graceful shutdown complete.`);
    } catch (err) {
      console.error(`💥 [${this.workerName}] Error during graceful shutdown:`, err.message);
      this.status = 'error';
      throw err;
    } finally {
      this.worker = null;
    }
  }

  /**
   * Pause the worker (stops picking up new jobs).
   */
  async pause() {
    if (this.worker) {
      await this.worker.pause();
      this.status = 'paused';
      console.log(`⏸️ [${this.workerName}] Worker paused.`);
    }
  }

  /**
   * Resume the worker (starts picking up new jobs again).
   */
  async resume() {
    if (this.worker) {
      await this.worker.resume();
      this.status = 'running';
      console.log(`▶️ [${this.workerName}] Worker resumed.`);
    }
  }

  /**
   * Check health and lifecycle status of the worker.
   */
  getHealth() {
    return {
      workerName: this.workerName,
      queueName: this.queueName,
      status: this.status,
      concurrency: this.options.concurrency,
      isPaused: this.worker ? this.worker.isPaused() : true,
      isRunning: !!this.worker,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIVATE: EVENT BINDINGS & LIFECYCLE LOGGING
  // ═══════════════════════════════════════════════════════════════════════════

  _bindEvents() {
    if (!this.worker) return;

    this.worker.on('active', (job) => {
      console.log(`⏳ [${this.workerName}] Job started: ${job.id} [${job.name}]`);
      this.onActive(job);
    });

    this.worker.on('completed', (job, result) => {
      console.log(`✅ [${this.workerName}] Job completed: ${job.id} [${job.name}]`);
      this.onCompleted(job, result);
    });

    this.worker.on('failed', (job, err) => {
      const errorMsg = err ? err.message : 'Unknown error';
      console.error(`❌ [${this.workerName}] Job failed: ${job ? job.id : 'unknown'} [${job ? job.name : 'unknown'}] — ${errorMsg}`);
      this.onFailed(job, err);
    });

    this.worker.on('stalled', (jobId) => {
      console.warn(`⚠️ [${this.workerName}] Job stalled: ${jobId} (worker died or lock renewal failed)`);
      this.onStalled(jobId);
    });

    this.worker.on('progress', (job, progress) => {
      console.log(`📈 [${this.workerName}] Job progress: ${job.id} is ${progress}%`);
      this.onProgress(job, progress);
    });

    this.worker.on('error', (err) => {
      console.error(`💥 [${this.workerName}] Internal BullMQ error:`, err.message);
      this.onError(err);
    });

    this.worker.on('drained', () => {
      console.log(`🧹 [${this.workerName}] Queue "${this.queueName}" is drained.`);
      this.onDrained();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SUBCLASS HOOKS (Optional overrides for specific worker implementations)
  // ═══════════════════════════════════════════════════════════════════════════

  onActive(job) {}
  onCompleted(job, result) {}
  onFailed(job, err) {}
  onStalled(jobId) {}
  onProgress(job, progress) {}
  onError(err) {}
  onDrained() {}
}

module.exports = BaseWorker;
