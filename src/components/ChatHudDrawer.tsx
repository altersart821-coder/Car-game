import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Globe, Keyboard, MessageSquare, Send, Users, X } from 'lucide-react';
import { useHorizontalDragScroll, useVerticalDragScroll } from './useSmoothScroll.ts';
import type { ChatMessage, DirectMessage } from '../shared/types.ts';

export interface ChatPeerOption {
  uid: string;
  name: string;
  avatarColor: string;
  online: boolean;
  unreadCount: number;
}

interface ChatHudDrawerProps {
  selfUid: string;
  messages: ChatMessage[];
  peers: ChatPeerOption[];
  friendPeers: ChatPeerOption[];
  activePeerUid: string | null;
  dmMessages: DirectMessage[];
  unreadCity: number;
  draft: string;
  onDraftChange: (text: string) => void;
  customKeyboardOpen?: boolean;
  suppressNativeKeyboard?: boolean;
  onOpenCustomKeyboard?: () => void;
  onToggleCustomKeyboard?: () => void;
  onSelectChannel: (peerUid: string | null) => void;
  onSendChat: (text: string) => void;
  onSendDm: (toUid: string, text: string) => void;
  onClose: () => void;
  compact?: boolean;
}

export const ChatHudDrawer: React.FC<ChatHudDrawerProps> = ({
  selfUid,
  messages,
  peers,
  friendPeers,
  activePeerUid,
  dmMessages,
  unreadCity,
  draft,
  onDraftChange,
  customKeyboardOpen = false,
  suppressNativeKeyboard = false,
  onOpenCustomKeyboard,
  onToggleCustomKeyboard,
  onSelectChannel,
  onSendChat,
  onSendDm,
  onClose,
  compact = false,
}) => {
  const [channelView, setChannelView] = useState<'city' | 'friends'>('city');
  const listRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const channelDrag = useHorizontalDragScroll(channelRef);
  const listDrag = useVerticalDragScroll(listRef);

  const activePeer = activePeerUid
    ? friendPeers.find((p) => p.uid === activePeerUid) ||
      peers.find((p) => p.uid === activePeerUid) ||
      null
    : null;
  const totalFriendUnread = friendPeers.reduce((acc, p) => acc + p.unreadCount, 0);
  const visibleCount = activePeerUid ? dmMessages.length : messages.length;

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleCount, activePeerUid, channelView]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    if (activePeerUid) {
      onSendDm(activePeerUid, clean);
    } else {
      onSendChat(clean);
    }
    onDraftChange('');
  };

  const showingFriendsDirectory = activePeerUid === null && channelView === 'friends';

  return (
    <div
      data-testid="hud-chat-drawer"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`pointer-events-auto bg-[#090d16]/95 border border-slate-600/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden ${
        compact ? 'w-72 h-52' : 'w-80 sm:w-96 h-64 sm:h-72'
      }`}
    >
      {/* Header */}
      <div className="shrink-0 px-3 py-1.5 bg-[#0f1625] border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {activePeerUid ? (
            <button
              type="button"
              data-testid="hud-chat-back-friends"
              onClick={() => {
                setChannelView('friends');
                onSelectChannel(null);
              }}
              aria-label="Back to Friends List"
              className="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          ) : null}
          {activePeer ? (
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                activePeer.online ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
          ) : showingFriendsDirectory ? (
            <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <MessageSquare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          )}
          <span className="text-xs font-extrabold text-white tracking-wide truncate">
            {activePeer
              ? activePeer.name
              : showingFriendsDirectory
                ? `Friends (${friendPeers.length})`
                : `City Chat (${messages.length})`}
          </span>
          {activePeer && (
            <span
              className={`text-[10px] font-bold shrink-0 ${
                activePeer.online ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              · {activePeer.online ? 'Online' : 'Offline'}
            </span>
          )}
        </div>
        <button
          type="button"
          data-testid="hud-chat-close"
          aria-label="Close Chat"
          onClick={onClose}
          className="p-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Conversation Switcher: City Chat + Friends Tab + Active Peer Quick Switch */}
      <div
        ref={channelRef}
        data-testid="hud-chat-channels"
        onPointerDown={channelDrag.onPointerDown}
        onClickCapture={channelDrag.onClickCapture}
        style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}
        className="shrink-0 px-2 py-1 border-b border-slate-800/80 bg-[#0c1220] flex items-center gap-1 smooth-scroll-x no-scrollbar select-none"
      >
        <button
          type="button"
          data-testid="hud-chat-tab-city"
          onClick={() => {
            setChannelView('city');
            onSelectChannel(null);
          }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activePeerUid === null && channelView === 'city'
              ? 'bg-cyan-500 text-slate-950'
              : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Globe className="w-3 h-3 shrink-0" />
          <span>City</span>
          {unreadCity > 0 && (activePeerUid !== null || channelView !== 'city') && (
            <span className="px-1 rounded-full bg-rose-500 text-white text-[9px] font-black leading-tight">
              {unreadCity}
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="hud-chat-tab-friends"
          onClick={() => {
            setChannelView('friends');
            onSelectChannel(null);
          }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            showingFriendsDirectory || (activePeerUid !== null && friendPeers.some((f) => f.uid === activePeerUid))
              ? 'bg-emerald-500 text-slate-950'
              : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
          }`}
        >
          <Users className="w-3 h-3 shrink-0" />
          <span>Friends ({friendPeers.length})</span>
          {totalFriendUnread > 0 && (
            <span className="px-1 rounded-full bg-rose-500 text-white text-[9px] font-black leading-tight">
              {totalFriendUnread}
            </span>
          )}
        </button>

        {peers
          .filter((p) => p.unreadCount > 0 || p.uid === activePeerUid)
          .map((p) => {
            const active = activePeerUid === p.uid;
            return (
              <button
                key={p.uid}
                type="button"
                data-testid={`hud-chat-peer-${p.uid}`}
                onClick={() => onSelectChannel(p.uid)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                  active
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-extrabold'
                    : 'bg-slate-800/85 border-slate-700/80 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    p.online ? 'bg-emerald-400' : 'bg-slate-500'
                  }`}
                />
                <span className="max-w-[85px] truncate">{p.name}</span>
                {p.unreadCount > 0 && !active && (
                  <span className="px-1 rounded-full bg-rose-500 text-white text-[9px] font-black leading-tight">
                    {p.unreadCount}
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {/* Main Scroll Body: City Messages OR Friends Directory OR Private 1-on-1 DM Thread */}
      <div
        ref={listRef}
        data-testid="hud-chat-messages"
        onPointerDown={listDrag.onPointerDown}
        onClickCapture={listDrag.onClickCapture}
        style={{
          touchAction: 'pan-y',
          overscrollBehaviorY: 'contain',
          overflowAnchor: 'none',
        }}
        className="flex-1 min-h-0 smooth-scroll-y p-2 space-y-1.5"
      >
        {showingFriendsDirectory ? (
          friendPeers.length === 0 ? (
            <div className="text-[11px] text-slate-400 text-center py-6 px-2">
              No friends yet. Accept friend requests in the Friends menu to send private messages!
            </div>
          ) : (
            <div className="space-y-1" data-testid="hud-chat-friends-list">
              {friendPeers.map((f) => (
                <button
                  key={f.uid}
                  type="button"
                  data-testid={`hud-chat-friend-${f.uid}`}
                  onClick={() => onSelectChannel(f.uid)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800/90 border border-slate-800 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
                      style={{ backgroundColor: f.avatarColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">{f.name}</div>
                      <div className={`text-[10px] font-semibold ${f.online ? 'text-emerald-400' : 'text-slate-500'}`}>
                        {f.online ? 'Online · Tap to message privately' : 'Offline · Private DM saved'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {f.unreadCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                        {f.unreadCount}
                      </span>
                    )}
                    <MessageSquare className="w-3.5 h-3.5 text-cyan-300" />
                  </div>
                </button>
              ))}
            </div>
          )
        ) : activePeerUid === null ? (
          messages.length === 0 ? (
            <div className="text-[11px] text-slate-400 text-center py-6">
              Say hello to the city! Messages also show above your character.
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className="text-xs bg-[#111827]/95 border border-slate-800 rounded-lg px-2.5 py-1.5 leading-snug"
              >
                <span className="font-extrabold mr-1.5" style={{ color: m.color }}>
                  {m.name}:
                </span>
                <span className="text-slate-100 break-words">{m.text}</span>
              </div>
            ))
          )
        ) : dmMessages.length === 0 ? (
          <div className="text-[11px] text-slate-400 text-center py-6">
            Private chat with <span className="text-white font-bold">{activePeer?.name || 'this friend'}</span>. Only you two can see these messages.
          </div>
        ) : (
          dmMessages.map((m) => {
            const isSelf = m.fromUid === selfUid;
            return (
              <div
                key={m.id}
                className={`text-xs border rounded-lg px-2.5 py-1.5 leading-snug ${
                  isSelf
                    ? 'bg-cyan-950/45 border-cyan-500/40'
                    : 'bg-[#111827]/95 border-slate-800'
                }`}
              >
                <span className="font-extrabold mr-1.5" style={{ color: m.senderColor }}>
                  {m.senderName}:
                </span>
                <span className="text-slate-100 break-words">{m.text}</span>
              </div>
            );
          })
        )}
      </div>

      {/* Message Input (Hidden while browsing Friends directory) */}
      {!showingFriendsDirectory && (
        <form
          onSubmit={handleSubmit}
          className="shrink-0 p-1.5 border-t border-slate-800 bg-[#0f1625] flex items-center gap-1"
        >
          <input
            ref={inputRef}
            type="text"
            data-testid="hud-chat-input"
            readOnly={suppressNativeKeyboard}
            inputMode={suppressNativeKeyboard ? 'none' : 'text'}
            value={draft}
            onPointerDown={(e) => {
              if (suppressNativeKeyboard && onOpenCustomKeyboard) {
                e.preventDefault();
                onOpenCustomKeyboard();
              }
            }}
            onFocus={() => {
              if (suppressNativeKeyboard && onOpenCustomKeyboard) {
                onOpenCustomKeyboard();
              }
            }}
            onClick={() => {
              if (suppressNativeKeyboard && onOpenCustomKeyboard) {
                onOpenCustomKeyboard();
              }
            }}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            maxLength={200}
            placeholder={
              activePeer ? `Private message ${activePeer.name}...` : 'Message city server...'
            }
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#090d16] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          {onToggleCustomKeyboard && (
            <button
              type="button"
              data-testid="hud-chat-keyboard-toggle"
              aria-label="Toggle In-Game Keyboard"
              title="In-Game Keyboard"
              onClick={onToggleCustomKeyboard}
              className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                customKeyboardOpen
                  ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-cyan-300'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="submit"
            data-testid="hud-chat-send"
            aria-label="Send chat message"
            className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      )}
    </div>
  );
};
