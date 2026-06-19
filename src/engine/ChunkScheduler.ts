export class ChunkScheduler {
  private currentChunkSize = 64 * 1024; // 64KB initial — safe for all browsers (WebRTC DataChannel limit)
  private cwnd = 32;                     // Larger initial window
  private ssthresh = 128;                // Higher threshold before CA
  private maxCwnd = 256;                 // Cap for fast LAN
  
  private rtt = 100; // default 100ms
  private lossCount = 0;
  private successCount = 0;
  private lanDetected = false;

  updateMetrics(rttSample: number, lossDetected: boolean): void {
    this.rtt = 0.9 * this.rtt + 0.1 * rttSample; // smoothed RTT

    // Mark as LAN once we see sub-10ms RTT
    if (rttSample > 0 && rttSample < 10) {
      this.lanDetected = true;
    }

    const isCongested = lossDetected || rttSample > 500;

    if (isCongested) {
      this.lossCount++;
      this.successCount = 0;
      
      // Multiplicative Decrease (half the congestion window)
      this.ssthresh = Math.max(2, Math.floor(this.cwnd / 2));
      this.cwnd = this.ssthresh;

      // Shrink chunk size to maintain reliability (min 64KB)
      this.currentChunkSize = Math.max(64 * 1024, Math.floor(this.currentChunkSize / 2));
      this.lanDetected = false;
    } else {
      this.successCount++;
      
      // Additive Increase
      if (this.cwnd < this.ssthresh) {
        // Slow start: grow exponentially
        this.cwnd = Math.min(this.maxCwnd, this.cwnd + 2);
      } else {
        // Congestion avoidance: grow linearly
        if (this.successCount >= this.cwnd) {
          this.cwnd++;
          this.successCount = 0;
        }
      }
      this.cwnd = Math.min(this.maxCwnd, this.cwnd);

      // Aggressively increase chunk size on LAN to reduce per-frame overhead
      if (this.lanDetected) {
        this.currentChunkSize = Math.min(2 * 1024 * 1024, this.currentChunkSize * 2);
      } else if (this.rtt < 50 && this.successCount > 4) {
        this.currentChunkSize = Math.min(1024 * 1024, this.currentChunkSize * 2);
      } else if (this.rtt > 150) {
        // High RTT, drop chunk size to prevent blocking WebRTC channel
        this.currentChunkSize = Math.max(64 * 1024, Math.floor(this.currentChunkSize / 2));
      }
    }
  }

  getChunkSize(): number {
    return Math.floor(this.currentChunkSize);
  }

  getWindowSize(): number {
    return this.cwnd;
  }

  getRtt(): number {
    return this.rtt;
  }
}
