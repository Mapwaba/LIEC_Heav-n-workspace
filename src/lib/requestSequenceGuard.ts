/**
 * Monotonic request-sequence guard preventing stale out-of-order async responses
 * from overwriting newer client state.
 */
export function createLatestRequestGuard() {
  let latestSeq = 0;
  return {
    next(): number {
      latestSeq += 1;
      return latestSeq;
    },
    isLatest(seq: number): boolean {
      return seq === latestSeq;
    },
  };
}
