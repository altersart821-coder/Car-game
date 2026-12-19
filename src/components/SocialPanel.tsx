import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Globe,
  Keyboard,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { ChatPeerOption } from './ChatHudDrawer.tsx';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useHorizontalDragScroll, useVerticalDragScroll } from './useSmoothScroll.ts';
import {
  formatMoney,
  type ChatMessage,
  type DirectMessage,
  type FriendEntry,
  type FriendRequest,
  type LeaderboardEntry,
  type LobbyInfo,
  type OutgoingFriendRequest,
} from '../shared/types.ts';

export type SocialTabMode = 'leaderboard' | 'chat' | 'lobbies' | 'friends';

interface SocialPanelProps {
  mode: SocialTabMode;
  selfUid: string;
  currentLobbyId: string;
  lobbies: LobbyInfo[];
  friends: string[];
  friendRequests: FriendRequest[];
  outgoingRequests?: OutgoingFriendRequest[];
  friendsStatus: FriendEntry[];
  onlinePlayers?: { uid: string; name: string; avatarColor: string }[];
  leaderboard: LeaderboardEntry[];
  chat: ChatMessage[];
  chatPeers: ChatPeerOption[];
  friendPeers: ChatPeerOption[];
  activeChatPeerUid: string | null;
  dmMessages: DirectMessage[];
  unreadCityChat: number;
  chatDraft: string;
  onChatDraftChange: (text: string) => void;
  customKeyboardOpen?: boolean;
  suppressNativeKeyboard?: boolean;
  onOpenCustomKeyboard?: () => void;
  onToggleCustomKeyboard?: () => void;
  onSwitchMode: (mode: SocialTabMode) => void;
  onSelectChatPeer: (peerUid: string | null) => void;
  onJoinLobby: (lobbyId: string) => void;
  onCreateLobby: (name: string) => void;
  onSendFriendRequest: (targetUid: string, targetMeta?: { name: string; avatarColor: string }) => void;
  onRespondFriendRequest: (fromUid: string, accept: boolean) => void;
  onRemoveFriend: (targetUid: string) => void;
  onVisitShowroom: (plotIndex: number) => void;
  onSendChat: (text: string) => void;
  onSendDm: (toUid: string, text: string) => void;
  onClose: () => void;
}

export const SocialPanel: React.FC<SocialPanelProps> = ({
  mode,
  selfUid,
  currentLobbyId,
  lobbies,
  friends,
  friendRequests,
  outgoingRequests = [],
  friendsStatus,
  onlinePlayers = [],
  leaderboard,
  chat,
  chatPeers,
  friendPeers,
  activeChatPeerUid,
  dmMessages,
  unreadCityChat,
  chatDraft,
  onChatDraftChange,
  customKeyboardOpen = false,
  suppressNativeKeyboard = false,
  onOpenCustomKeyboard,
  onToggleCustomKeyboard,
  onSwitchMode,
  onSelectChatPeer,
  onJoinLobby,
  onCreateLobby,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onVisitShowroom,
  onSendChat,
  onSendDm,
  onClose,
}) => {
  const [sortBy, setSortBy] = useState<'money' | 'income'>('money');
  const [friendsSubTab, setFriendsSubTab] = useState<'friends' | 'requests'>('friends');
  const [chatSubView, setChatSubView] = useState<'city' | 'friends'>('city');
  const [roomName, setRoomName] = useState('');

  const headerTabsRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const peerBarRef = useRef<HTMLDivElement>(null);

  const tabsDrag = useHorizontalDragScroll(headerTabsRef);
  const bodyDrag = useVerticalDragScroll(bodyScrollRef);
  const peerDrag = useHorizontalDragScroll(peerBarRef);

  const activePeer = activeChatPeerUid
    ? friendPeers.find((p) => p.uid === activeChatPeerUid) ||
      chatPeers.find((p) => p.uid === activeChatPeerUid) ||
      null
    : null;
  const totalFriendUnread = friendPeers.reduce((acc, p) => acc + p.unreadCount, 0);
  const totalUnreadDms = chatPeers.reduce((acc, p) => acc + p.unreadCount, 0);
  const totalUnreadAll = unreadCityChat + Math.max(totalFriendUnread, totalUnreadDms);

  useEffect(() => {
    if (mode !== 'chat') return;
    const el = bodyScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [mode, chat.length, dmMessages.length, activeChatPeerUid, chatSubView]);

  const sortedBoard = useMemo(() => {
    const copy = leaderboard.filter((e) => e.online);
    copy.sort((a, b) => (sortBy === 'money' ? b.money - a.money : b.incomePerSec - a.incomePerSec));
    return copy;
  }, [leaderboard, sortBy]);

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatDraft.trim();
    if (!clean) return;
    if (activeChatPeerUid) {
      onSendDm(activeChatPeerUid, clean);
    } else {
      onSendChat(clean);
    }
    onChatDraftChange('');
  };

  const handleRoomCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateLobby(roomName.trim());
    setRoomName('');
  };

  const openDmWith = (uid: string) => {
    setChatSubView('friends');
    onSelectChatPeer(uid);
    onSwitchMode('chat');
  };

  return (
    <div
      className={`fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto ${
        customKeyboardOpen && mode === 'chat' ? 'pb-[204px] lg:pb-[218px]' : ''
      }`}
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="social-panel"
        className="w-[92vw] max-w-[480px] sm:w-[84vw] sm:max-w-[580px] lg:w-full lg:max-w-3xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header Tabs */}
        <div className="shrink-0 px-3 sm:px-3.5 py-2 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div
            ref={headerTabsRef}
            onPointerDown={tabsDrag.onPointerDown}
            onClickCapture={tabsDrag.onClickCapture}
            style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}
            className="flex items-center gap-1.5 smooth-scroll-x no-scrollbar min-w-0 select-none"
          >
            {(
              [
                { id: 'lobbies', label: 'Servers', icon: Globe, badge: 0 },
                { id: 'friends', label: `Friends (${friendsStatus.length})`, icon: Users, badge: friendRequests.length },
                { id: 'leaderboard', label: 'Ranks', icon: Trophy, badge: 0 },
                { id: 'chat', label: 'Chat', icon: MessageSquare, badge: totalUnreadAll },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = mode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`social-tab-${t.id}`}
                  onClick={() => onSwitchMode(t.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {t.label}
                  {t.badge > 0 && (
                    <span className="px-1.5 py-0.2 rounded bg-rose-500 text-white text-[10px] font-black">
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <ModalCloseButton onClose={onClose} label="Close Social Panel" />
        </div>

        {/* Servers / Lobbies Tab */}
        {mode === 'lobbies' && (
          <div
            ref={bodyScrollRef}
            onPointerDown={bodyDrag.onPointerDown}
            onClickCapture={bodyDrag.onClickCapture}
            style={{ touchAction: 'pan-y', overscrollBehavior: 'contain', overflowAnchor: 'none' }}
            className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4 space-y-3.5"
          >
            <form onSubmit={handleRoomCreate} className="bg-[#111827] border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                maxLength={28}
                placeholder="New Private Room Name..."
                className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-[#090d16] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Private City
              </button>
            </form>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pb-4">
              {lobbies.map((lobby) => {
                const isHere = lobby.id === currentLobbyId;
                return (
                  <div
                    key={lobby.id}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                      isHere ? 'bg-cyan-950/35 border-cyan-500/60' : 'bg-[#111827] border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                        {lobby.isPrivate ? (
                          <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        ) : (
                          <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        )}
                        <span className="truncate">{lobby.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {lobby.region} · {lobby.playerCount}/{lobby.maxPlayers} Drivers Online
                      </div>
                    </div>
                    {isHere ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-bold shrink-0">
                        Connected
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onJoinLobby(lobby.id);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold cursor-pointer shrink-0"
                      >
                        Join
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Friends & Requests Tab */}
        {mode === 'friends' && (
          <>
            <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0d1320] flex items-center gap-2">
              <button
                type="button"
                data-testid="friends-subtab-friends"
                onClick={() => setFriendsSubTab('friends')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  friendsSubTab === 'friends'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>FRIENDS ({friendsStatus.length})</span>
              </button>
              <button
                type="button"
                data-testid="friends-subtab-requests"
                onClick={() => setFriendsSubTab('requests')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  friendsSubTab === 'requests'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>REQUESTS</span>
                {friendRequests.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                    {friendRequests.length}
                  </span>
                )}
              </button>
            </div>

            <div
              ref={bodyScrollRef}
              onPointerDown={bodyDrag.onPointerDown}
              onClickCapture={bodyDrag.onClickCapture}
              style={{ touchAction: 'pan-y', overscrollBehavior: 'contain', overflowAnchor: 'none' }}
              className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4 space-y-3.5"
            >
              {friendsSubTab === 'friends' ? (
                <div className="space-y-2 pb-4" data-testid="friends-accepted-list">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Accepted Friends ({friendsStatus.length})
                    </div>
                    {friendRequests.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFriendsSubTab('requests')}
                        className="text-[11px] font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
                      >
                        {friendRequests.length} pending request{friendRequests.length > 1 ? 's' : ''} →
                      </button>
                    )}
                  </div>
                  {friendsStatus.length === 0 ? (
                    <div className="p-6 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-2">
                      <div className="text-xs font-bold text-slate-300">No accepted friends yet</div>
                      <div className="text-[11px] text-slate-400">
                        Open the <span className="text-amber-300 font-bold">Requests</span> tab to accept incoming
                        requests or send requests to online players.
                      </div>
                    </div>
                  ) : (
                    friendsStatus.map((f) => (
                      <div
                        key={f.uid}
                        data-testid={`friend-card-${f.uid}`}
                        className="p-3 rounded-xl bg-[#111827] border border-slate-800 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                            style={{ backgroundColor: f.avatarColor }}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-white truncate flex items-center gap-1.5">
                              <span className="truncate">{f.name}</span>
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded font-black uppercase tracking-wider shrink-0 ${
                                  f.online
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {f.online ? 'Online' : 'Offline'}
                              </span>
                              <button
                                type="button"
                                data-testid={`friend-remove-${f.uid}`}
                                aria-label={`Remove ${f.name}`}
                                title={`Remove ${f.name}`}
                                onClick={() => onRemoveFriend(f.uid)}
                                className="ml-0.5 p-0.5 rounded bg-rose-950/80 hover:bg-rose-600 border border-rose-500/45 text-rose-300 hover:text-white cursor-pointer shrink-0 transition-colors"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {f.online ? f.lobbyName || 'In City' : 'Currently Offline'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openDmWith(f.uid)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Chat
                          </button>
                          {f.online && f.lobbyId && f.lobbyId !== currentLobbyId && (
                            <button
                              type="button"
                              onClick={() => {
                                onJoinLobby(f.lobbyId!);
                                onClose();
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                            >
                              Join
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-4 pb-4" data-testid="friends-requests-list">
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Incoming Friend Requests ({friendRequests.length})
                    </div>
                    {friendRequests.length === 0 ? (
                      <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 text-center text-xs text-slate-400">
                        No pending friend requests right now.
                      </div>
                    ) : (
                      friendRequests.map((req) => (
                        <div
                          key={req.fromUid}
                          data-testid={`friend-request-row-${req.fromUid}`}
                          className="p-3 rounded-xl bg-[#111827] border border-amber-500/45 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                              style={{ backgroundColor: req.fromColor }}
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white truncate">{req.fromName}</div>
                              <div className="text-[10px] text-amber-300/90 font-semibold">
                                Wants to be your friend
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              data-testid={`friend-accept-${req.fromUid}`}
                              onClick={() => onRespondFriendRequest(req.fromUid, true)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black uppercase tracking-wide flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              ACCEPT
                            </button>
                            <button
                              type="button"
                              data-testid={`friend-reject-${req.fromUid}`}
                              onClick={() => onRespondFriendRequest(req.fromUid, false)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-800/80 border border-rose-500/45 text-rose-200 text-xs font-black uppercase tracking-wide flex items-center gap-1 cursor-pointer"
                              title="Reject Request"
                            >
                              <X className="w-3.5 h-3.5 shrink-0" />
                              REJECT
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Send Friend Requests to Online Players */}
                  {(() => {
                    const addable = new Map<string, { uid: string; name: string; avatarColor: string }>();
                    for (const p of onlinePlayers) {
                      if (!p.uid || p.uid === selfUid || friends.includes(p.uid)) continue;
                      addable.set(p.uid, p);
                    }
                    for (const e of leaderboard) {
                      if (!e.uid || e.uid === selfUid || !e.online || friends.includes(e.uid)) continue;
                      if (!addable.has(e.uid)) {
                        addable.set(e.uid, { uid: e.uid, name: e.name, avatarColor: e.avatarColor });
                      }
                    }
                    const candidates = Array.from(addable.values());
                    if (candidates.length === 0) return null;
                    return (
                      <div className="space-y-2 pt-1 border-t border-slate-800/80">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-1">
                          Add Online Players ({candidates.length})
                        </div>
                        {candidates.map((p) => {
                          const sent = outgoingRequests.find((o) => o.toUid === p.uid);
                          const isPending = sent?.status === 'pending';
                          return (
                            <div
                              key={p.uid}
                              className="p-2.5 rounded-xl bg-[#111827] border border-slate-800 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                                  style={{ backgroundColor: p.avatarColor }}
                                />
                                <span className="text-xs sm:text-sm font-bold text-white truncate">{p.name}</span>
                              </div>
                              {isPending ? (
                                <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-400 text-[11px] font-bold shrink-0">
                                  Pending
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  data-testid={`friend-send-${p.uid}`}
                                  onClick={() =>
                                    onSendFriendRequest(p.uid, { name: p.name, avatarColor: p.avatarColor })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                                >
                                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                                  Add Friend
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </>
        )}

        {/* Leaderboard Tab */}
        {mode === 'leaderboard' && (
          <>
            <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0d1320] flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSortBy('money')}
                className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                  sortBy === 'money' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Richest Tycoons
              </button>
              <button
                type="button"
                onClick={() => setSortBy('income')}
                className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                  sortBy === 'income' ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Highest $/sec
              </button>
            </div>

            <div
              ref={bodyScrollRef}
              onPointerDown={bodyDrag.onPointerDown}
              onClickCapture={bodyDrag.onClickCapture}
              style={{ touchAction: 'pan-y', overscrollBehavior: 'contain', overflowAnchor: 'none' }}
              className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-3.5 space-y-2"
            >
              {sortedBoard.map((entry, idx) => {
                const isSelf = entry.uid === selfUid;
                const isFriend = friends.includes(entry.uid);
                return (
                  <div
                    key={entry.uid}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      isSelf ? 'bg-cyan-950/35 border-cyan-500/50' : 'bg-[#111827] border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-5 text-center font-extrabold text-xs text-slate-400 tabular-nums shrink-0">
                        #{idx + 1}
                      </div>
                      <div
                        className="w-3 h-3 rounded-sm shrink-0 border border-white/25"
                        style={{ backgroundColor: entry.avatarColor }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{entry.name}</span>
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-semibold shrink-0 ${
                              entry.online
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {entry.online ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          LVL {entry.level} · {entry.carCount} Cars · {entry.propertyCount || 0} Props
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right tabular-nums">
                        <div className="text-xs font-extrabold text-amber-300">
                          {formatMoney(entry.money)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-400">
                          +{formatMoney(entry.incomePerSec)}/s
                        </div>
                      </div>
                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => openDmWith(entry.uid)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                            title={`Message ${entry.name}`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          {isFriend ? (
                            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-300" title="Friends">
                              <UserCheck className="w-3.5 h-3.5" />
                            </span>
                          ) : outgoingRequests.some((o) => o.toUid === entry.uid && o.status === 'pending') ? (
                            <span className="px-2 py-1 rounded-lg bg-slate-800 text-slate-400 text-[10px] font-bold" title="Request Pending">
                              Pending
                            </span>
                          ) : friendRequests.some((r) => r.fromUid === entry.uid) ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSwitchMode('friends');
                                setFriendsSubTab('requests');
                              }}
                              className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[10px] font-bold cursor-pointer"
                              title="Review incoming friend request"
                            >
                              Requested
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onSendFriendRequest(entry.uid, {
                                  name: entry.name,
                                  avatarColor: entry.avatarColor,
                                })
                              }
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                              title="Add Friend"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {entry.online && (
                        <button
                          type="button"
                          onClick={() => {
                            onVisitShowroom(entry.plotIndex);
                            onClose();
                          }}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          Visit
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Chat Tab — City Chat + Friends Private 1-on-1 Conversations */}
        {mode === 'chat' && (
          <>
            <div
              ref={peerBarRef}
              onPointerDown={peerDrag.onPointerDown}
              onClickCapture={peerDrag.onClickCapture}
              style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}
              className="shrink-0 px-3 py-2 border-b border-slate-800 bg-[#0d1320] flex items-center gap-1.5 smooth-scroll-x no-scrollbar select-none"
            >
              <button
                type="button"
                data-testid="social-chat-city"
                onClick={() => {
                  setChatSubView('city');
                  onSelectChatPeer(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeChatPeerUid === null && chatSubView === 'city'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                City Server Chat
                {unreadCityChat > 0 && (activeChatPeerUid !== null || chatSubView !== 'city') && (
                  <span className="px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                    {unreadCityChat}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="social-chat-friends"
                onClick={() => {
                  setChatSubView('friends');
                  onSelectChatPeer(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  (activeChatPeerUid === null && chatSubView === 'friends') ||
                  (activeChatPeerUid !== null && friendPeers.some((f) => f.uid === activeChatPeerUid))
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Friends ({friendPeers.length})
                {totalFriendUnread > 0 && (
                  <span className="px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                    {totalFriendUnread}
                  </span>
                )}
              </button>

              {chatPeers
                .filter((p) => p.unreadCount > 0 || p.uid === activeChatPeerUid)
                .map((peer) => {
                  const active = activeChatPeerUid === peer.uid;
                  return (
                    <button
                      key={peer.uid}
                      type="button"
                      data-testid={`social-chat-peer-${peer.uid}`}
                      onClick={() => onSelectChatPeer(peer.uid)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-extrabold'
                          : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          peer.online ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                      <span>{peer.name}</span>
                      {peer.unreadCount > 0 && !active && (
                        <span className="px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                          {peer.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>

            {activePeer && (
              <div className="shrink-0 px-3.5 py-1.5 border-b border-slate-800/70 bg-[#0b101b] flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2 font-bold text-white">
                  <button
                    type="button"
                    data-testid="social-chat-back-friends"
                    onClick={() => {
                      setChatSubView('friends');
                      onSelectChatPeer(null);
                    }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    Friends
                  </button>
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: activePeer.avatarColor }} />
                  <span>Private Chat with {activePeer.name}</span>
                </div>
                <span className={activePeer.online ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                  {activePeer.online ? 'Online Now' : 'Offline'}
                </span>
              </div>
            )}

            <div
              ref={bodyScrollRef}
              onPointerDown={bodyDrag.onPointerDown}
              onClickCapture={bodyDrag.onClickCapture}
              style={{ touchAction: 'pan-y', overscrollBehavior: 'contain', overflowAnchor: 'none' }}
              className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-3.5 space-y-2"
            >
              {activeChatPeerUid === null && chatSubView === 'friends' ? (
                friendPeers.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-2">
                    <div className="text-xs font-bold text-slate-300">No accepted friends yet</div>
                    <div className="text-[11px] text-slate-400">
                      Accept or add friends in the Friends tab to send private 1-on-1 messages.
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2" data-testid="social-chat-friends-list">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      Select a Friend for Private Chat ({friendPeers.length})
                    </div>
                    {friendPeers.map((f) => (
                      <button
                        key={f.uid}
                        type="button"
                        data-testid={`social-chat-friend-${f.uid}`}
                        onClick={() => onSelectChatPeer(f.uid)}
                        className="w-full p-3 rounded-xl bg-[#111827] hover:bg-slate-800/90 border border-slate-800 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                            style={{ backgroundColor: f.avatarColor }}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-white truncate">{f.name}</div>
                            <div className={`text-[11px] ${f.online ? 'text-emerald-400' : 'text-slate-400'}`}>
                              {f.online ? 'Online · Open private conversation' : 'Offline · Messages stay private'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {f.unreadCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                              {f.unreadCount} new
                            </span>
                          )}
                          <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-bold flex items-center gap-1">
                            <MessageSquare className="w-3.5 h-3.5" />
                            Message
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : activeChatPeerUid === null ? (
                chat.length === 0 ? (
                  <div className="text-center text-xs text-slate-500 py-10">
                    No messages in this city server yet. Say hello to other drivers!
                  </div>
                ) : (
                  chat.map((m) => (
                    <div key={m.id} className="text-sm bg-[#111827] border border-slate-800/80 rounded-lg px-3 py-2">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: m.color }} />
                        <span className="font-bold text-xs" style={{ color: m.color }}>
                          {m.name}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-slate-200 text-xs break-words">{m.text}</div>
                    </div>
                  ))
                )
              ) : dmMessages.length === 0 ? (
                <div className="text-center text-xs text-slate-500 py-10">
                  No messages with <span className="text-white font-bold">{activePeer?.name || 'this player'}</span> yet. Messages are saved privately between you two.
                </div>
              ) : (
                dmMessages.map((m) => {
                  const isSelf = m.fromUid === selfUid;
                  return (
                    <div
                      key={m.id}
                      className={`text-sm border rounded-lg px-3 py-2 ${
                        isSelf
                          ? 'bg-cyan-950/35 border-cyan-500/40'
                          : 'bg-[#111827] border-slate-800/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: m.senderColor }} />
                        <span className="font-bold text-xs" style={{ color: m.senderColor }}>
                          {m.senderName}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-slate-200 text-xs break-words">{m.text}</div>
                    </div>
                  );
                })
              )}
            </div>

            {!(activeChatPeerUid === null && chatSubView === 'friends') && (
              <form onSubmit={handleChatSubmit} className="shrink-0 p-2.5 sm:p-3 border-t border-slate-800 bg-[#0f1625] flex gap-2">
                <input
                  type="text"
                  data-testid="social-chat-input"
                  readOnly={suppressNativeKeyboard}
                  inputMode={suppressNativeKeyboard ? 'none' : 'text'}
                  value={chatDraft}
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
                  onChange={(e) => onChatDraftChange(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  maxLength={200}
                  placeholder={
                    activePeer
                      ? `Send a private message to ${activePeer.name}...`
                      : 'Message players in your server...'
                  }
                  className="flex-1 px-3 py-2 rounded-lg bg-[#090d16] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                {onToggleCustomKeyboard && (
                  <button
                    type="button"
                    data-testid="social-chat-keyboard-toggle"
                    aria-label="Toggle In-Game Keyboard"
                    title="In-Game Keyboard"
                    onClick={onToggleCustomKeyboard}
                    className={`px-2.5 py-2 rounded-lg border cursor-pointer shrink-0 flex items-center justify-center ${
                      customKeyboardOpen
                        ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-cyan-300'
                    }`}
                  >
                    <Keyboard className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  data-testid="social-chat-send"
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
};
