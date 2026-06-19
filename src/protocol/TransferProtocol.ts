export interface SackPayload {
  type: 'sack';
  sessionId: string;
  cumulativeAck: number; // Highest chunk index received in sequence
  sackList: number[];    // Out-of-order chunk indexes received beyond cumulativeAck
}

export class TransferProtocol {
  // Generate a Selective ACK (SACK) frame from the receiver's completed bitmap
  static generateSack(completed: boolean[]): { cumulativeAck: number; sackList: number[] } {
    let cumulativeAck = -1;
    
    // Find the highest continuous sequence of received chunks
    for (let i = 0; i < completed.length; i++) {
      if (completed[i]) {
        cumulativeAck = i;
      } else {
        break;
      }
    }

    const sackList: number[] = [];
    // Collect out-of-order chunks beyond the cumulative ACK
    for (let i = cumulativeAck + 1; i < completed.length; i++) {
      if (completed[i]) {
        sackList.push(i);
      }
    }

    return { cumulativeAck, sackList };
  }

  // Determine the next set of chunk indexes the sender should transmit
  static getNextChunkSequence(
    cumulativeAck: number,
    sackList: number[],
    totalChunks: number,
    windowSize: number,
    completed: boolean[] // Optional sender-side record of acknowledged chunks
  ): number[] {
    const sequence: number[] = [];
    const sackSet = new Set(sackList);

    // Starting from the first unacknowledged chunk
    let idx = cumulativeAck + 1;

    while (sequence.length < windowSize && idx < totalChunks) {
      const isPeerAcked = sackSet.has(idx);
      const isSelfAcked = completed[idx];

      if (!isPeerAcked && !isSelfAcked) {
        sequence.push(idx);
      }
      idx++;
    }

    return sequence;
  }
}
