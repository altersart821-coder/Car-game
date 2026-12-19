import React from 'react';
import { Globe, Mic, MicOff, PhoneOff, RefreshCw, Users, Volume2, X } from 'lucide-react';
import type { VoiceChannelMode, VoicePeerInfo } from '../shared/types.ts';

interface VoiceChatPanelProps {
  channel: VoiceChannelMode;
  muted: boolean;
  localSpeaking: boolean;
  micError: string | null;
  selfUid: string;
  selfName: string;
  selfColor: string;
  peers: VoicePeerInfo[];
  friendsCount: number;
  compact?: boolean;
  onSelectChannel: (channel: 'friends' | 'world') => void;
  onToggleMute: () => void;
  onLeaveVoice: () => void;
  onRetryMic: () => void;
  onClose: () => void;
}

export const VoiceChatPanel: React.FC<VoiceChatPanelProps> = ({
  channel,
  muted,
  localSpeaking,
  micError,
  selfUid,
  selfName,
  selfColor,
  peers,
  friendsCount,
  compact = false,
  onSelectChannel,
  onToggleMute,
  onLeaveVoice,
  onRetryMic,
  onClose,
}) => {
  const visiblePeers = peers.filter((p) => p.uid !== selfUid && (channel === 'none' || p.channel === channel));

  return (
    <div
      data-testid="voice-chat-panel"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto bg-[#090d16]/96 border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-88px)] ${
        compact ? 'w-[272px]' : 'w-[308px]'
      }`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {channel === 'none' || muted ? (
            <MicOff className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-black uppercase tracking-wider text-white truncate">
              Voice Chat
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {channel === 'friends'
                ? 'Connected · Friends Only'
                : channel === 'world'
                  ? 'Connected · All / World'
                  : 'Select a voice channel'}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="voice-panel-close"
          onClick={onClose}
          aria-label="Close Voice Panel"
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Two Required Voice Channel Options */}
      <div className="p-3 space-y-2 overflow-y-auto smooth-scroll-y">
        <button
          type="button"
          data-testid="voice-option-friends"
          onClick={() => onSelectChannel('friends')}
          className={`w-full p-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
            channel === 'friends'
              ? 'bg-emerald-500/20 border-emerald-400 text-white'
              : 'bg-[#111827] hover:bg-slate-800/90 border-slate-800 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                channel === 'friends' ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-cyan-300'
              }`}
            >
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black uppercase tracking-wide truncate">
                FRIENDS VOICE CHAT
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Accepted friends only ({friendsCount} friends)
              </div>
            </div>
          </div>
          {channel === 'friends' && (
            <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 text-[10px] font-black uppercase shrink-0">
              LIVE
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="voice-option-world"
          onClick={() => onSelectChannel('world')}
          className={`w-full p-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
            channel === 'world'
              ? 'bg-cyan-500/20 border-cyan-400 text-white'
              : 'bg-[#111827] hover:bg-slate-800/90 border-slate-800 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                channel === 'world' ? 'bg-cyan-400 text-slate-950' : 'bg-slate-800 text-amber-300'
              }`}
            >
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black uppercase tracking-wide truncate">
                ALL / WORLD VOICE CHAT
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Talk to everyone across the city
              </div>
            </div>
          </div>
          {channel === 'world' && (
            <span className="px-2 py-0.5 rounded bg-cyan-400 text-slate-950 text-[10px] font-black uppercase shrink-0">
              LIVE
            </span>
          )}
        </button>

        {/* Mic Permission Notice / Retry */}
        {micError && (
          <div
            data-testid="voice-mic-error"
            className="p-2 rounded-xl bg-amber-950/60 border border-amber-500/50 text-[11px] text-amber-200 flex items-center justify-between gap-2"
          >
            <span className="leading-snug">{micError}</span>
            <button
              type="button"
              onClick={onRetryMic}
              className="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] uppercase flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {/* Active Session Controls + Live Participant List */}
        {channel !== 'none' && (
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="voice-mute-btn"
                onClick={onToggleMute}
                className={`flex-1 py-2 px-3 rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  muted
                    ? 'bg-rose-500/25 border border-rose-400/70 text-rose-200 hover:bg-rose-500/35'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                }`}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{muted ? 'UNMUTE' : 'MUTE'}</span>
              </button>
              <button
                type="button"
                data-testid="voice-leave-btn"
                onClick={onLeaveVoice}
                className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-rose-900/70 border border-slate-700 hover:border-rose-500/60 text-slate-200 hover:text-rose-100 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>LEAVE</span>
              </button>
            </div>

            <div className="space-y-1 max-h-36 smooth-scroll-y">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                In Voice ({visiblePeers.length + 1})
              </div>
              {/* Self Row */}
              <div className="px-2.5 py-1.5 rounded-lg bg-[#111827] border border-slate-800 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: selfColor }}
                  />
                  <span className="font-bold text-white truncate">{selfName} (You)</span>
                </div>
                {muted ? (
                  <MicOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                ) : localSpeaking ? (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
                ) : (
                  <Mic className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                )}
              </div>

              {visiblePeers.length === 0 ? (
                <div className="px-2.5 py-2 rounded-lg bg-[#0d1320] text-[11px] text-slate-400 text-center">
                  {channel === 'friends'
                    ? 'Waiting for friends to join Friends Voice...'
                    : 'Waiting for other players to join World Voice...'}
                </div>
              ) : (
                visiblePeers.map((p) => (
                  <div
                    key={p.uid}
                    data-testid={`voice-peer-${p.uid}`}
                    className="px-2.5 py-1.5 rounded-lg bg-[#111827] border border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: p.avatarColor }}
                      />
                      <span className="font-bold text-slate-200 truncate">{p.name}</span>
                    </div>
                    {p.muted ? (
                      <MicOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : p.speaking ? (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
                    ) : (
                      <Mic className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
