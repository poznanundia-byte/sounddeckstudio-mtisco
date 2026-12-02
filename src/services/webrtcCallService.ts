import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getAudioContext, getStudioMasterNode, isWebAudioSupported } from '../audio/studioAudio';

export type SocialCallType = 'audio' | 'video';
export type SocialCallStatus = 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed';

export interface SocialCallRecord {
  id: string;
  callerId: string;
  callerName: string;
  callerHandle?: string;
  callerAvatar?: string;
  calleeId: string;
  calleeName: string;
  calleeHandle?: string;
  calleeAvatar?: string;
  participants: [string, string];
  callType: SocialCallType;
  status: SocialCallStatus;
  offerType?: 'offer';
  offerSdp?: string;
  answerType?: 'answer';
  answerSdp?: string;
  callerMuted?: boolean;
  callerCameraOff?: boolean;
  calleeMuted?: boolean;
  calleeCameraOff?: boolean;
  endedBy?: string;
  startedAtMs?: number;
  endedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SocialCallCandidateRecord {
  id: string;
  callId: string;
  senderId: string;
  participants: [string, string];
  candidate: string;
  sdpMid?: string;
  sdpMLineIndex?: number;
  createdAtMs: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isCallableUserId(uid?: string | null): boolean {
  if (!uid || typeof uid !== 'string') return false;
  if (uid.startsWith('seed_')) return false;
  return VALID_ID_REGEX.test(uid);
}

export async function createSocialCallDoc(payload: {
  callerId: string;
  callerName: string;
  callerHandle?: string;
  callerAvatar?: string;
  calleeId: string;
  calleeName: string;
  calleeHandle?: string;
  calleeAvatar?: string;
  callType: SocialCallType;
  offerSdp: string;
  callerMuted?: boolean;
  callerCameraOff?: boolean;
}): Promise<{ callId: string; participants: [string, string] }> {
  const path = 'social_calls';
  const participants: [string, string] = [payload.callerId, payload.calleeId];

  const docData: Record<string, unknown> = {
    callerId: payload.callerId,
    callerName: payload.callerName.trim().slice(0, 80) || 'Creator',
    calleeId: payload.calleeId,
    calleeName: payload.calleeName.trim().slice(0, 80) || 'Creator',
    participants,
    callType: payload.callType,
    status: 'ringing',
    offerType: 'offer',
    offerSdp: payload.offerSdp.slice(0, 24000),
    callerMuted: Boolean(payload.callerMuted ?? false),
    callerCameraOff: Boolean(payload.callerCameraOff ?? payload.callType === 'audio'),
    calleeMuted: false,
    calleeCameraOff: payload.callType === 'audio',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (payload.callerHandle?.trim()) {
    docData.callerHandle = payload.callerHandle.trim().slice(0, 64);
  }
  if (payload.callerAvatar?.trim()) {
    docData.callerAvatar = payload.callerAvatar.trim().slice(0, 45000);
  }
  if (payload.calleeHandle?.trim()) {
    docData.calleeHandle = payload.calleeHandle.trim().slice(0, 64);
  }
  if (payload.calleeAvatar?.trim()) {
    docData.calleeAvatar = payload.calleeAvatar.trim().slice(0, 45000);
  }

  try {
    const docRef = await addDoc(collection(db, 'social_calls'), docData);
    return { callId: docRef.id, participants };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSocialCallDoc(
  callId: string,
  patch: Partial<{
    offerType: 'offer';
    offerSdp: string;
    answerType: 'answer';
    answerSdp: string;
    callerMuted: boolean;
    callerCameraOff: boolean;
    calleeMuted: boolean;
    calleeCameraOff: boolean;
    callType: SocialCallType;
    status: SocialCallStatus;
    endedBy: string;
    startedAtMs: number;
    endedAtMs: number;
  }>
): Promise<void> {
  const path = `social_calls/${callId}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.offerType !== undefined) cleanPatch.offerType = patch.offerType;
  if (patch.offerSdp !== undefined) cleanPatch.offerSdp = patch.offerSdp.slice(0, 24000);
  if (patch.answerType !== undefined) cleanPatch.answerType = patch.answerType;
  if (patch.answerSdp !== undefined) cleanPatch.answerSdp = patch.answerSdp.slice(0, 24000);
  if (patch.callerMuted !== undefined) cleanPatch.callerMuted = Boolean(patch.callerMuted);
  if (patch.callerCameraOff !== undefined) cleanPatch.callerCameraOff = Boolean(patch.callerCameraOff);
  if (patch.calleeMuted !== undefined) cleanPatch.calleeMuted = Boolean(patch.calleeMuted);
  if (patch.calleeCameraOff !== undefined) cleanPatch.calleeCameraOff = Boolean(patch.calleeCameraOff);
  if (patch.callType !== undefined) cleanPatch.callType = patch.callType;
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if (patch.endedBy !== undefined && isCallableUserId(patch.endedBy)) {
    cleanPatch.endedBy = patch.endedBy;
  }
  if (patch.startedAtMs !== undefined && Number.isFinite(patch.startedAtMs)) {
    cleanPatch.startedAtMs = Math.max(0, Math.round(patch.startedAtMs));
  }
  if (patch.endedAtMs !== undefined && Number.isFinite(patch.endedAtMs)) {
    cleanPatch.endedAtMs = Math.max(0, Math.round(patch.endedAtMs));
  }

  try {
    await updateDoc(doc(db, 'social_calls', callId), cleanPatch);
  } catch (error) {
    // Call doc updates after terminal state are ignored by callers if already closed
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('permission-denied') && (patch.status === 'ended' || patch.status === 'missed')) {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addSocialCallCandidate(
  callId: string,
  payload: {
    senderId: string;
    participants: [string, string];
    candidateInit: RTCIceCandidateInit;
  }
): Promise<void> {
  const candidateStr = (payload.candidateInit.candidate || '').trim();
  if (!candidateStr) return;

  const path = `social_calls/${callId}/candidates`;
  const docData: Record<string, unknown> = {
    callId,
    senderId: payload.senderId,
    participants: payload.participants,
    candidate: candidateStr.slice(0, 2048),
    createdAt: serverTimestamp(),
  };

  if (typeof payload.candidateInit.sdpMid === 'string' && payload.candidateInit.sdpMid.length > 0) {
    docData.sdpMid = payload.candidateInit.sdpMid.slice(0, 64);
  }
  if (
    typeof payload.candidateInit.sdpMLineIndex === 'number' &&
    Number.isInteger(payload.candidateInit.sdpMLineIndex) &&
    payload.candidateInit.sdpMLineIndex >= 0 &&
    payload.candidateInit.sdpMLineIndex <= 32
  ) {
    docData.sdpMLineIndex = payload.candidateInit.sdpMLineIndex;
  }

  try {
    await addDoc(collection(db, 'social_calls', callId, 'candidates'), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapSocialCallSnapshot(id: string, d: Record<string, unknown>): SocialCallRecord {
  const participantsRaw = Array.isArray(d.participants) ? d.participants : ['', ''];
  const participants: [string, string] = [
    String(participantsRaw[0] || d.callerId || ''),
    String(participantsRaw[1] || d.calleeId || ''),
  ];
  const createdStamp = d.createdAt as { toMillis?: () => number } | undefined;
  const updatedStamp = d.updatedAt as { toMillis?: () => number } | undefined;

  return {
    id,
    callerId: String(d.callerId || ''),
    callerName: String(d.callerName || 'Creator'),
    callerHandle: typeof d.callerHandle === 'string' ? d.callerHandle : undefined,
    callerAvatar: typeof d.callerAvatar === 'string' ? d.callerAvatar : undefined,
    calleeId: String(d.calleeId || ''),
    calleeName: String(d.calleeName || 'Creator'),
    calleeHandle: typeof d.calleeHandle === 'string' ? d.calleeHandle : undefined,
    calleeAvatar: typeof d.calleeAvatar === 'string' ? d.calleeAvatar : undefined,
    participants,
    callType: d.callType === 'video' ? 'video' : 'audio',
    status: (['ringing', 'accepted', 'declined', 'ended', 'missed'].includes(String(d.status))
      ? d.status
      : 'ringing') as SocialCallStatus,
    offerType: d.offerType === 'offer' ? 'offer' : undefined,
    offerSdp: typeof d.offerSdp === 'string' ? d.offerSdp : undefined,
    answerType: d.answerType === 'answer' ? 'answer' : undefined,
    answerSdp: typeof d.answerSdp === 'string' ? d.answerSdp : undefined,
    callerMuted: typeof d.callerMuted === 'boolean' ? d.callerMuted : false,
    callerCameraOff: typeof d.callerCameraOff === 'boolean' ? d.callerCameraOff : false,
    calleeMuted: typeof d.calleeMuted === 'boolean' ? d.calleeMuted : false,
    calleeCameraOff: typeof d.calleeCameraOff === 'boolean' ? d.calleeCameraOff : false,
    endedBy: typeof d.endedBy === 'string' ? d.endedBy : undefined,
    startedAtMs: typeof d.startedAtMs === 'number' ? d.startedAtMs : undefined,
    endedAtMs: typeof d.endedAtMs === 'number' ? d.endedAtMs : undefined,
    createdAtMs: createdStamp?.toMillis?.() ?? Date.now(),
    updatedAtMs: updatedStamp?.toMillis?.() ?? Date.now(),
  };
}

export function subscribeIncomingCallsForUser(
  uid: string,
  onCalls: (calls: SocialCallRecord[]) => void
): Unsubscribe {
  const path = 'social_calls';
  const q = query(
    collection(db, 'social_calls'),
    where('participants', 'array-contains', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      const incoming = snapshot.docs
        .map((d) => mapSocialCallSnapshot(d.id, d.data() as Record<string, unknown>))
        .filter(
          (call) =>
            call.calleeId === uid &&
            call.status === 'ringing' &&
            now - call.createdAtMs < 95_000
        )
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onCalls(incoming);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeCallDocument(
  callId: string,
  onCall: (call: SocialCallRecord | null) => void
): Unsubscribe {
  const path = `social_calls/${callId}`;
  return onSnapshot(
    doc(db, 'social_calls', callId),
    (snap) => {
      if (!snap.exists()) {
        onCall(null);
        return;
      }
      onCall(mapSocialCallSnapshot(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeCallCandidates(
  callId: string,
  currentUserId: string,
  onCandidates: (candidates: SocialCallCandidateRecord[]) => void
): Unsubscribe {
  const path = `social_calls/${callId}/candidates`;
  // Query includes participants filter to align with strict Firestore list rules without O(n) get()
  const q = query(
    collection(db, 'social_calls', callId, 'candidates'),
    where('participants', 'array-contains', currentUserId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SocialCallCandidateRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const pRaw = Array.isArray(data.participants) ? data.participants : ['', ''];
        const stamp = data.createdAt as { toMillis?: () => number } | undefined;
        return {
          id: d.id,
          callId: String(data.callId || callId),
          senderId: String(data.senderId || ''),
          participants: [String(pRaw[0] || ''), String(pRaw[1] || '')],
          candidate: String(data.candidate || ''),
          sdpMid: typeof data.sdpMid === 'string' ? data.sdpMid : undefined,
          sdpMLineIndex:
            typeof data.sdpMLineIndex === 'number' ? data.sdpMLineIndex : undefined,
          createdAtMs: stamp?.toMillis?.() ?? Date.now(),
        };
      });
      rows.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onCandidates(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// ============================================================================
// Web Audio WhatsApp-Style Ringtone & Dialtone Synthesizer
// Routes through getStudioMasterNode so Bluetooth / Wired Headset / Volume work
// ============================================================================

let toneIntervalId: number | null = null;
let toneActiveMode: 'incoming' | 'outgoing' | null = null;

function playTonePulse(freq: number, durationSec: number, gainPeak = 0.08, delaySec = 0): void {
  if (!isWebAudioSupported()) return;
  try {
    const ctx = getAudioContext();
    const master = getStudioMasterNode(ctx);
    const now = ctx.currentTime + delaySec;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(master);

    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  } catch {
    // Ignore autoplay restrictions before first user interaction
  }
}

export function stopCallTones(): void {
  if (toneIntervalId !== null && typeof window !== 'undefined') {
    window.clearInterval(toneIntervalId);
    toneIntervalId = null;
  }
  toneActiveMode = null;
}

export function startIncomingRingtone(): void {
  if (typeof window === 'undefined') return;
  if (toneActiveMode === 'incoming') return;
  stopCallTones();
  toneActiveMode = 'incoming';

  const triggerMarimbaPattern = () => {
    // Crisp marimba-like WhatsApp incoming chime triad
    playTonePulse(587.33, 0.16, 0.09, 0.0); // D5
    playTonePulse(739.99, 0.16, 0.09, 0.14); // F#5
    playTonePulse(880.0, 0.22, 0.1, 0.28); // A5
    playTonePulse(1174.66, 0.34, 0.08, 0.44); // D6
  };

  triggerMarimbaPattern();
  toneIntervalId = window.setInterval(triggerMarimbaPattern, 2300);
}

export function startOutgoingDialtone(): void {
  if (typeof window === 'undefined') return;
  if (toneActiveMode === 'outgoing') return;
  stopCallTones();
  toneActiveMode = 'outgoing';

  const triggerRingback = () => {
    playTonePulse(440, 0.55, 0.055, 0.0);
    playTonePulse(480, 0.55, 0.045, 0.0);
  };

  triggerRingback();
  toneIntervalId = window.setInterval(triggerRingback, 2800);
}

export function playCallConnectedChime(): void {
  stopCallTones();
  playTonePulse(523.25, 0.11, 0.08, 0);
  playTonePulse(783.99, 0.18, 0.09, 0.09);
}

export function playCallEndedTone(): void {
  stopCallTones();
  playTonePulse(480, 0.12, 0.07, 0);
  playTonePulse(320, 0.2, 0.07, 0.11);
}
