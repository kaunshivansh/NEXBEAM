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

  // Determine the next set of chunk indexes the sender should transmit (prioritizing holes)
  static getNextChunkSequence(
    cumulativeAck: number,
    sackList: number[],
    totalChunks: number,
    windowSize: number,
    completed: boolean[]
  ): number[] {
    const sackSet = new Set(sackList);
    const sequence: number[] = [];

    // Phase 1: Fill holes between cumulativeAck+1 and the first SACK entry (retransmits first)
    const firstSack = sackList.length > 0 ? sackList[0] : totalChunks;
    for (let i = cumulativeAck + 1; i < firstSack && sequence.length < windowSize; i++) {
      if (!completed[i] && !sackSet.has(i)) {
        sequence.push(i);
      }
    }

    // Phase 2: Send new chunks beyond the highest SACK entry
    const highestSack = sackList.length > 0 ? sackList[sackList.length - 1] : cumulativeAck;
    for (let i = highestSack + 1; i < totalChunks && sequence.length < windowSize; i++) {
      if (!completed[i] && !sackSet.has(i)) {
        sequence.push(i);
      }
    }

    return sequence;
  }
}
