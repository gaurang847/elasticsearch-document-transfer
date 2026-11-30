/**
 * Terminal and CI progress reporter with per-target tracking, throughput, and duration metrics.
 */
class ProgressTracker {
  /**
   * @param {Object} [options]
   * @param {string} [options.label='Transfer']
   * @param {boolean} [options.silent=false]
   */
  constructor(options = {}) {
    this.label = options.label || 'Transfer';
    this.silent = Boolean(options.silent);

    this.totalHits = null;
    this.transferredCount = 0;
    this.failedCount = 0;
    this.startTime = Date.now();
    this.lastRenderTime = 0;
    this.isTTY = Boolean(process.stdout.isTTY);

    /** @type {Map<number|string, { index: number|string, name: string, type: string, transferred: number, failed: number }>} */
    this._targets = new Map();
    this._interval = null;
  }

  start() {
    if (this.silent) return;

    this.startTime = Date.now();
    this._interval = setInterval(() => this.render(), 1000);
  }

  setTotal(total) {
    if (typeof total === 'number' && !isNaN(total)) {
      this.totalHits = total;
    }
  }

  /**
   * Registers an individual target for progress and summary reporting.
   * @param {number|string} id
   * @param {{ name: string, type: string }} meta
   */
  registerTarget(id, { name, type }) {
    this._targets.set(id, {
      index: id,
      name,
      type,
      transferred: 0,
      failed: 0,
    });
  }

  /**
   * Updates metrics for a specific registered target and refreshes aggregate counters.
   * @param {number|string} id
   * @param {{ transferred?: number, failed?: number }} stats
   */
  updateTarget(id, { transferred, failed } = {}) {
    const entry = this._targets.get(id);
    if (!entry) return;

    if (typeof transferred === 'number') {
      entry.transferred = transferred;
    }
    if (typeof failed === 'number') {
      entry.failed = failed;
    }

    const entries = Array.from(this._targets.values());
    this.transferredCount =
      entries.length === 1
        ? entries[0].transferred
        : Math.min(...entries.map(item => item.transferred));
    this.failedCount = entries.reduce((sum, item) => sum + item.failed, 0);
  }

  /**
   * Returns per-target metrics in registration order.
   * @returns {Array<{ index: number|string, name: string, type: string, transferred: number, failed: number }>}
   */
  getTargetSummaries() {
    return Array.from(this._targets.values()).map(item => ({ ...item }));
  }

  /**
   * Direct single-counter update (for standalone tracker usage).
   * @param {{ transferred?: number, failed?: number }} stats
   */
  update({ transferred, failed } = {}) {
    if (typeof transferred === 'number') {
      this.transferredCount = transferred;
    }
    if (typeof failed === 'number') {
      this.failedCount = failed;
    }
  }

  render(isFinal = false) {
    if (this.silent) return;

    const elapsedMs = Math.max(1, Date.now() - this.startTime);
    const elapsedSec = (elapsedMs / 1000).toFixed(1);
    const rate = Math.round((this.transferredCount / elapsedMs) * 1000);

    let progressStr = `${this.label}: ${this.transferredCount.toLocaleString()} docs`;

    if (this.totalHits !== null && this.totalHits > 0) {
      const pct = Math.min(100, Math.round((this.transferredCount / this.totalHits) * 100));
      progressStr += ` / ${this.totalHits.toLocaleString()} (${pct}%)`;
    }

    if (this._targets.size > 1) {
      const targetBits = Array.from(this._targets.values())
        .map(t => `${t.name}: ${t.transferred.toLocaleString()}${t.failed > 0 ? ` (${t.failed} err)` : ''}`)
        .join(', ');
      progressStr += ` [${targetBits}]`;
    }

    progressStr += ` | ${rate.toLocaleString()} docs/sec | ${elapsedSec}s`;

    if (this.failedCount > 0) {
      progressStr += ` | ${this.failedCount.toLocaleString()} failed`;
    }

    if (this.isTTY) {
      process.stdout.write(`\r${progressStr.padEnd(80)}`);
      if (isFinal) {
        process.stdout.write('\n');
      }
    } else if (isFinal || Date.now() - this.lastRenderTime >= 5000) {
      console.log(progressStr);
      this.lastRenderTime = Date.now();
    }
  }

  finish() {
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }

    if (this.silent) return;

    this.render(true);

    const elapsedSec = ((Date.now() - this.startTime) / 1000).toFixed(2);
    const avgRate = Math.round(this.transferredCount / Math.max(0.001, elapsedSec));

    console.log('\n--- Transfer Summary ---');
    console.log(`Status:      ${this.failedCount > 0 ? 'Completed with errors' : 'Completed'}`);
    console.log(`Transferred: ${this.transferredCount.toLocaleString()} docs`);
    if (this.failedCount > 0) {
      console.log(`Failed:      ${this.failedCount.toLocaleString()} docs`);
    }
    console.log(`Duration:    ${elapsedSec}s`);
    console.log(`Throughput:  ${avgRate.toLocaleString()} docs/sec`);

    if (this._targets.size > 0) {
      console.log('Targets:');
      for (const t of this._targets.values()) {
        const errPart = t.failed > 0 ? `, ${t.failed.toLocaleString()} failed` : '';
        console.log(`  • [${t.type}] ${t.name}: ${t.transferred.toLocaleString()} transferred${errPart}`);
      }
    }

    console.log('------------------------\n');
  }
}

module.exports = { ProgressTracker };
