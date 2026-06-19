export class ChunkScheduler {
  private currentChunkSize = 128 * 1024;
  private cwnd = 4; // Congestion window (number of parallel chunks)
  private ssthresh = 16;
  
  private rtt = 100; // default 100ms
  private lossCount = 0;
  private successCount = 0;

  // Track dynamic network state
  updateMetrics(rttSample: number, lossDetected: boolean): void {
    this.rtt = 0.9 * this.rtt + 0.1 * rttSample; // smoothed RTT

    if (lossDetected) {
      this.lossCount++;
      this.successCount = 0;
      
      // Multiplicative Decrease (half the congestion window)
      this.ssthresh = Math.max(2, Math.floor(this.cwnd / 2));
      this.cwnd = this.ssthresh;

      // Shrink chunk size to maintain reliability in poor conditions
      this.currentChunkSize = Math.max(64 * 1024, this.currentChunkSize / 2);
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

      // If RTT is low, increase chunk size to reduce frame overhead
      if (this.rtt < 50 && this.successCount > 10) {
        this.currentChunkSize = Math.min(1024 * 1024, this.currentChunkSize * 2);
      } else if (this.rtt > 150) {
        // High RTT, drop chunk size to prevent blocking WebRTC channel
        this.currentChunkSize = Math.max(128 * 1024, this.currentChunkSize / 2);
      }
    }

    console.log(`Scheduler stats: cwnd=${this.cwnd}, chunk={${this.currentChunkSize / 1024}KB}, rtt=${Math.round(this.rtt)}ms`);
  }

  getChunkSize(): number {
    return Math.floor(this.currentChunkSize);
  }

  getWindowSize(): number {
    return this.cwnd;
  }
}
