export class ChunkScheduler {
  private currentChunkSize = 256 * 1024; // Start at 256KB for performance
  private cwnd = 16;                     // Aggressive initial window for LAN
  private ssthresh = 64;                 // Higher ssthresh before CA kicks in
  private maxCwnd = 128;                 // Hard cap to prevent runaway
  
  private rtt = 100; // default 100ms
  private lossCount = 0;
  private successCount = 0;

  // Track dynamic network state
  updateMetrics(rttSample: number, lossDetected: boolean): void {
    this.rtt = 0.9 * this.rtt + 0.1 * rttSample; // smoothed RTT

    const isCongested = lossDetected || rttSample > 500;

    if (isCongested) {
      this.lossCount++;
      this.successCount = 0;
      
      // Multiplicative Decrease (half the congestion window)
      this.ssthresh = Math.max(2, Math.floor(this.cwnd / 2));
      this.cwnd = this.ssthresh;

      // Shrink chunk size to maintain reliability in poor conditions (min 128KB)
      this.currentChunkSize = Math.max(128 * 1024, this.currentChunkSize / 2);
    } else {
      this.successCount++;
      
      // Additive Increase
      if (this.cwnd < this.ssthresh) {
        // Slow start: grow exponentially
        this.cwnd++;
      } else {
        // Congestion avoidance: grow linearly
        if (this.successCount >= this.cwnd) {
          this.cwnd++;
          this.successCount = 0;
        }
      }
      this.cwnd = Math.min(this.maxCwnd, this.cwnd);

      // If RTT is low, increase chunk size to reduce frame overhead
      if (this.rtt < 50 && this.successCount > this.cwnd) {
        this.currentChunkSize = Math.min(1024 * 1024, this.currentChunkSize * 2);
      } else if (this.rtt > 150) {
        // High RTT, drop chunk size to prevent blocking WebRTC channel
        this.currentChunkSize = Math.max(128 * 1024, this.currentChunkSize / 2);
      }
    }

    console.log(`Scheduler stats: cwnd=${this.cwnd}, chunk=${this.currentChunkSize / 1024}KB, rtt=${Math.round(this.rtt)}ms`);
  }

  getChunkSize(): number {
    return Math.floor(this.currentChunkSize);
  }

  getWindowSize(): number {
    return this.cwnd;
  }
}
