import type { VoiceChannelMode, VoiceSignalKind } from '../shared/types.ts';

export interface VoiceSignalOutgoing {
  toUid: string;
  channel: 'friends' | 'world';
  kind: VoiceSignalKind;
  payload: string;
}

export interface VoiceSignalIncoming {
  fromUid: string;
  channel: 'friends' | 'world';
  kind: VoiceSignalKind;
  payload: string;
}

interface PeerSession {
  peerUid: string;
  channel: 'friends' | 'world';
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  pendingIce: RTCIceCandidateInit[];
  makingOffer: boolean;
  polite: boolean;
  addedLocalTracks: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export class VoiceChatManager {
  private selfUid = '';
  private activeChannel: VoiceChannelMode = 'none';
  private muted = false;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, PeerSession>();

  private audioHostEl: HTMLDivElement | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micMonitorTimer: number | null = null;
  private lastLocalSpeaking = false;

  private readonly onSendSignal: (sig: VoiceSignalOutgoing) => void;
  private readonly onLocalSpeakingChange: (speaking: boolean) => void;
  private readonly onMicErrorChange: (err: string | null) => void;

  private readonly handleUserGestureUnlock = (): void => {
    this.unlockPlayback();
  };

  constructor(opts: {
    onSendSignal: (sig: VoiceSignalOutgoing) => void;
    onLocalSpeakingChange: (speaking: boolean) => void;
    onMicErrorChange: (err: string | null) => void;
  }) {
    this.onSendSignal = opts.onSendSignal;
    this.onLocalSpeakingChange = opts.onLocalSpeakingChange;
    this.onMicErrorChange = opts.onMicErrorChange;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.handleUserGestureUnlock, { passive: true });
      window.addEventListener('keydown', this.handleUserGestureUnlock, { passive: true });
    }
  }

  public setSelfUid(uid: string): void {
    this.selfUid = uid;
  }

  public async joinChannel(
    channel: 'friends' | 'world',
    muted: boolean,
  ): Promise<{ micReady: boolean; error: string | null }> {
    const channelChanged = this.activeChannel !== channel;
    this.activeChannel = channel;
    this.muted = muted;

    if (channelChanged) {
      this.closeAllPeers(false);
    }

    const micRes = await this.ensureMicrophone();
    this.applyMuteState();
    this.unlockPlayback();
    if (micRes.micReady && this.localStream && this.activeChannel === channel) {
      await this.attachLocalTracksToExistingPeers();
    }
    return micRes;
  }

  public async retryMicrophone(): Promise<{ micReady: boolean; error: string | null }> {
    const res = await this.ensureMicrophone();
    this.applyMuteState();
    this.unlockPlayback();
    if (res.micReady && this.localStream && this.activeChannel !== 'none') {
      await this.attachLocalTracksToExistingPeers();
    }
    return res;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMuteState();
    this.unlockPlayback();
    if (muted && this.lastLocalSpeaking) {
      this.lastLocalSpeaking = false;
      this.onLocalSpeakingChange(false);
    }
  }

  public leaveChannel(): void {
    this.activeChannel = 'none';
    this.closeAllPeers(true);
    this.stopMicrophone();
    if (this.lastLocalSpeaking) {
      this.lastLocalSpeaking = false;
      this.onLocalSpeakingChange(false);
    }
    this.onMicErrorChange(null);
  }

  public syncPeers(targetPeerUids: string[], channel: VoiceChannelMode): void {
    if (channel === 'none' || !this.selfUid || this.activeChannel !== channel) {
      if (channel === 'none') {
        this.closeAllPeers(false);
      }
      return;
    }

    const desiredSet = new Set(targetPeerUids.filter((id) => id && id !== this.selfUid));
    for (const [peerUid, session] of this.peers.entries()) {
      if (!desiredSet.has(peerUid) || session.channel !== channel) {
        this.closePeer(peerUid, true);
      }
    }

    for (const peerUid of desiredSet) {
      if (!this.peers.has(peerUid)) {
        const session = this.createPeerSession(peerUid, channel);
        const isInitiator = this.selfUid < peerUid;
        if (isInitiator) {
          this.sendNegotiationOffer(session).catch(() => {});
        }
      }
    }
  }

  public async handleSignal(sig: VoiceSignalIncoming): Promise<void> {
    if (
      !this.selfUid ||
      this.activeChannel === 'none' ||
      sig.channel !== this.activeChannel ||
      sig.fromUid === this.selfUid
    ) {
      return;
    }

    if (sig.kind === 'bye') {
      this.closePeer(sig.fromUid, false);
      return;
    }

    let session = this.peers.get(sig.fromUid);
    if (!session) {
      if (sig.kind === 'answer') return;
      session = this.createPeerSession(sig.fromUid, sig.channel);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(sig.payload) as Record<string, unknown>;
    } catch {
      return;
    }

    const pc = session.pc;
    try {
      if (sig.kind === 'offer') {
        const sdp = parsed as unknown as RTCSessionDescriptionInit;
        const offerCollision = session.makingOffer || pc.signalingState !== 'stable';
        if (offerCollision && !session.polite) {
          return;
        }
        if (offerCollision && pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this.ensureLocalTracksOnPeer(session, false);
        await this.flushPendingIce(session);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          this.onSendSignal({
            toUid: session.peerUid,
            channel: session.channel,
            kind: 'answer',
            payload: JSON.stringify(pc.localDescription),
          });
        }
      } else if (sig.kind === 'answer') {
        const sdp = parsed as unknown as RTCSessionDescriptionInit;
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await this.flushPendingIce(session);
        }
      } else if (sig.kind === 'ice') {
        const candidate = parsed as unknown as RTCIceCandidateInit;
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          session.pendingIce.push(candidate);
        }
      }
    } catch {
      // Ignore transient WebRTC negotiation races
    }
  }

  public destroy(): void {
    this.leaveChannel();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.handleUserGestureUnlock);
      window.removeEventListener('keydown', this.handleUserGestureUnlock);
    }
    if (this.audioHostEl) {
      this.audioHostEl.remove();
      this.audioHostEl = null;
    }
  }

  private getAudioHost(): HTMLDivElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    if (this.audioHostEl && document.body.contains(this.audioHostEl)) {
      return this.audioHostEl;
    }
    const existing = document.getElementById('apex-voice-audio-root');
    if (existing instanceof HTMLDivElement) {
      this.audioHostEl = existing;
      return existing;
    }
    const host = document.createElement('div');
    host.id = 'apex-voice-audio-root';
    host.setAttribute('aria-hidden', 'true');
    host.style.position = 'fixed';
    host.style.width = '0px';
    host.style.height = '0px';
    host.style.overflow = 'hidden';
    host.style.pointerEvents = 'none';
    host.style.opacity = '0';
    document.body.appendChild(host);
    this.audioHostEl = host;
    return host;
  }

  private unlockPlayback(): void {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    for (const peer of this.peers.values()) {
      if (peer.audioEl.srcObject && peer.audioEl.paused) {
        peer.audioEl.play().catch(() => {});
      }
    }
  }

  private async ensureLocalTracksOnPeer(session: PeerSession, renegotiate: boolean): Promise<void> {
    if (!this.localStream || session.addedLocalTracks) return;
    const tracks = this.localStream.getAudioTracks();
    if (tracks.length === 0) return;

    const primaryTrack = tracks[0];
    let attached = false;
    const transceivers = session.pc.getTransceivers?.() || [];
    for (const tr of transceivers) {
      if (tr.receiver?.track?.kind === 'audio' || tr.sender?.track?.kind === 'audio' || tr.direction === 'recvonly') {
        try {
          tr.direction = 'sendrecv';
          await tr.sender.replaceTrack(primaryTrack);
          attached = true;
          break;
        } catch {
          // Fall back to addTrack below
        }
      }
    }
    if (!attached) {
      for (const track of tracks) {
        session.pc.addTrack(track, this.localStream);
      }
    }
    session.addedLocalTracks = true;
    if (renegotiate && session.pc.signalingState === 'stable') {
      await this.sendNegotiationOffer(session).catch(() => {});
    }
  }

  private async attachLocalTracksToExistingPeers(): Promise<void> {
    if (!this.localStream) return;
    for (const peer of this.peers.values()) {
      await this.ensureLocalTracksOnPeer(peer, true);
    }
  }

  private async ensureMicrophone(): Promise<{ micReady: boolean; error: string | null }> {
    if (this.localStream && this.localStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      this.onMicErrorChange(null);
      this.applyMuteState();
      return { micReady: true, error: null };
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const err = 'Microphone unavailable in this browser (listen-only mode).';
      this.onMicErrorChange(err);
      return { micReady: false, error: err };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      this.localStream = stream;
      this.applyMuteState();
      this.onMicErrorChange(null);
      this.startSpeakingMonitor(stream);
      return { micReady: true, error: null };
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      const msg =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Microphone permission denied — allow mic access to talk (listen-only active).'
          : 'No active microphone detected — listen-only mode active.';
      this.onMicErrorChange(msg);
      return { micReady: false, error: msg };
    }
  }

  private applyMuteState(): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !this.muted;
    }
  }

  private startSpeakingMonitor(stream: MediaStream): void {
    this.stopSpeakingMonitor();
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      this.audioCtx = ctx;
      this.analyser = analyser;

      const samples = new Uint8Array(analyser.frequencyBinCount);
      this.micMonitorTimer = window.setInterval(() => {
        if (!this.analyser || this.activeChannel === 'none') return;
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        if (this.muted) {
          if (this.lastLocalSpeaking) {
            this.lastLocalSpeaking = false;
            this.onLocalSpeakingChange(false);
          }
          return;
        }
        this.analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const centered = (samples[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        const speaking = rms > 0.025;
        if (speaking !== this.lastLocalSpeaking) {
          this.lastLocalSpeaking = speaking;
          this.onLocalSpeakingChange(speaking);
        }
      }, 120);
    } catch {
      // Ignore AudioContext restriction errors
    }
  }

  private stopSpeakingMonitor(): void {
    if (this.micMonitorTimer !== null) {
      window.clearInterval(this.micMonitorTimer);
      this.micMonitorTimer = null;
    }
    this.analyser = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private stopMicrophone(): void {
    this.stopSpeakingMonitor();
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }
  }

  private createPeerSession(peerUid: string, channel: 'friends' | 'world'): PeerSession {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.muted = false;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.volume = 1.0;
    const host = this.getAudioHost();
    if (host) {
      host.appendChild(audioEl);
    }

    const session: PeerSession = {
      peerUid,
      channel,
      pc,
      audioEl,
      pendingIce: [],
      makingOffer: false,
      polite: this.selfUid > peerUid,
      addedLocalTracks: false,
    };

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
      session.addedLocalTracks = true;
    } else {
      // Allow receive-only WebRTC negotiation when microphone is unavailable/listen-only
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (ev) => {
      if (!ev.candidate || this.activeChannel !== channel) return;
      this.onSendSignal({
        toUid: peerUid,
        channel,
        kind: 'ice',
        payload: JSON.stringify(ev.candidate.toJSON()),
      });
    };

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
      if (audioEl.srcObject !== remoteStream) {
        audioEl.srcObject = remoteStream;
      }
      audioEl.play().catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.unlockPlayback();
      } else if (pc.connectionState === 'failed') {
        if (this.selfUid < peerUid && this.activeChannel === channel) {
          this.sendNegotiationOffer(session, true).catch(() => {});
        }
      }
    };

    this.peers.set(peerUid, session);
    return session;
  }

  private async sendNegotiationOffer(session: PeerSession, iceRestart = false): Promise<void> {
    if (this.activeChannel !== session.channel) return;
    if (session.makingOffer) return;
    if (!iceRestart && session.pc.signalingState !== 'stable') return;
    try {
      session.makingOffer = true;
      const offer = await session.pc.createOffer({ iceRestart });
      if (this.activeChannel !== session.channel) return;
      await session.pc.setLocalDescription(offer);
      if (session.pc.localDescription) {
        this.onSendSignal({
          toUid: session.peerUid,
          channel: session.channel,
          kind: 'offer',
          payload: JSON.stringify(session.pc.localDescription),
        });
      }
    } finally {
      session.makingOffer = false;
    }
  }

  private async flushPendingIce(session: PeerSession): Promise<void> {
    if (session.pendingIce.length === 0) return;
    const queued = session.pendingIce.splice(0, session.pendingIce.length);
    for (const candidate of queued) {
      await session.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
  }

  private closePeer(peerUid: string, notifyBye: boolean): void {
    const session = this.peers.get(peerUid);
    if (!session) return;
    this.peers.delete(peerUid);
    if (notifyBye && this.selfUid) {
      this.onSendSignal({
        toUid: peerUid,
        channel: session.channel,
        kind: 'bye',
        payload: '{}',
      });
    }
    try {
      session.pc.onicecandidate = null;
      session.pc.ontrack = null;
      session.pc.onconnectionstatechange = null;
      session.pc.close();
    } catch {
      // Ignore close error
    }
    try {
      session.audioEl.pause();
      session.audioEl.srcObject = null;
      session.audioEl.remove();
    } catch {
      // Ignore audio element cleanup error
    }
  }

  private closeAllPeers(notifyBye: boolean): void {
    for (const peerUid of Array.from(this.peers.keys())) {
      this.closePeer(peerUid, notifyBye);
    }
  }
}
