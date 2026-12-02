import { useEffect, useRef, useState } from 'react';
import {
  acquireWorkerHeartbeat,
  subscribeWorkerHeartbeat,
} from '../audio/dawWorkerBridge';

export interface WorkerHeartbeatMonitorState {
  /** True while the WebWorker emitted a live heartbeat within the last ~3.5s */
  workerAlive: boolean;
  /** Incrementing heartbeat counter received from the WebWorker */
  heartbeatSeq: number;
  /** Seconds elapsed since the UI last saw a progress percentage/stage advance */
  secondsSinceProgress: number;
  /** True when active & no progress update arrived for > 5 seconds (triggers "Still Processing..." pulse) */
  isStillProcessing: boolean;
}

/**
 * Monitors the WebWorker's periodic heartbeat signal during long-running audio tasks
 * (e.g., AI stem extraction, multitrack mixdown, WAV chunk streaming).
 * Whenever no progress advance is reported for more than `stallThresholdMs` (default 5000ms),
 * `isStillProcessing` flips true so the UI triggers its "Still Processing..." pulse animation.
 */
export function useWorkerHeartbeat(
  active: boolean,
  progressSignature: string | number | null,
  sessionLabel = 'audio_pipeline',
  stallThresholdMs = 5000
): WorkerHeartbeatMonitorState {
  const lastProgressAtRef = useRef<number>(Date.now());
  const lastSignatureRef = useRef<string | number | null>(progressSignature);
  const lastBeatAtRef = useRef<number>(0);

  const [state, setState] = useState<WorkerHeartbeatMonitorState>({
    workerAlive: false,
    heartbeatSeq: 0,
    secondsSinceProgress: 0,
    isStillProcessing: false,
  });

  // Reset the no-progress timer immediately whenever progress advances
  useEffect(() => {
    if (!active) return;
    if (progressSignature !== lastSignatureRef.current) {
      lastSignatureRef.current = progressSignature;
      lastProgressAtRef.current = Date.now();
      setState((prev) =>
        prev.isStillProcessing || prev.secondsSinceProgress > 0
          ? { ...prev, secondsSinceProgress: 0, isStillProcessing: false }
          : prev
      );
    }
  }, [active, progressSignature]);

  useEffect(() => {
    if (!active) {
      lastSignatureRef.current = null;
      lastBeatAtRef.current = 0;
      setState({
        workerAlive: false,
        heartbeatSeq: 0,
        secondsSinceProgress: 0,
        isStillProcessing: false,
      });
      return;
    }

    lastProgressAtRef.current = Date.now();
    lastSignatureRef.current = progressSignature;

    const releaseLease = acquireWorkerHeartbeat(sessionLabel);
    const unsubscribe = subscribeWorkerHeartbeat((snap) => {
      lastBeatAtRef.current = snap.lastHeartbeatAt;
      const now = Date.now();
      const sinceProgressMs = now - lastProgressAtRef.current;
      setState({
        workerAlive: true,
        heartbeatSeq: snap.seq,
        secondsSinceProgress: Math.floor(sinceProgressMs / 1000),
        isStillProcessing: sinceProgressMs >= stallThresholdMs,
      });
    });

    const tick = window.setInterval(() => {
      const now = Date.now();
      const sinceProgressMs = now - lastProgressAtRef.current;
      const beatFresh = lastBeatAtRef.current > 0 && now - lastBeatAtRef.current < 3500;
      setState((prev) => {
        const nextSec = Math.floor(sinceProgressMs / 1000);
        const nextStall = sinceProgressMs >= stallThresholdMs;
        if (
          prev.workerAlive === beatFresh &&
          prev.secondsSinceProgress === nextSec &&
          prev.isStillProcessing === nextStall
        ) {
          return prev;
        }
        return {
          ...prev,
          workerAlive: beatFresh,
          secondsSinceProgress: nextSec,
          isStillProcessing: nextStall,
        };
      });
    }, 300);

    return () => {
      window.clearInterval(tick);
      unsubscribe();
      releaseLease();
    };
  }, [active, sessionLabel, stallThresholdMs]);

  return state;
}
