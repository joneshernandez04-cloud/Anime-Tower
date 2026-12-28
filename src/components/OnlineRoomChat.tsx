import React, { useEffect, useRef, useState } from 'react';
import type { OnlineRoomChatMessage } from '../game/roomTypes';
import { AvatarPortrait } from './AvatarSprite';
import { PixelUiIcon } from './ui/PixelUiIcon';

const CHAT_EMOJIS = [
  '😀', '😂', '🤣', '😎', '🔥',
  '👑', '⚔️', '🏴‍☠️', '🎉', '👏',
  '🤯', '😱', '💀', '😭', '👀',
  '🫡', '❤️', '💯', '👍', '✨',
] as const;

export interface OnlineChatHeaderButtonProps {
  isOpen: boolean;
  unreadCount: number;
  onClick: () => void;
  sizeClass?: string;
}

export const OnlineChatHeaderButton: React.FC<OnlineChatHeaderButtonProps> = ({
  isOpen,
  unreadCount,
  onClick,
  sizeClass = 'h-8 w-8 sm:h-9 sm:w-9',
}) => (
  <button
    type="button"
    data-testid="ingame-chat-toggle-btn"
    aria-expanded={isOpen}
    aria-label={isOpen ? 'Cerrar chat' : 'Abrir chat'}
    title="Chat"
    onClick={onClick}
    className={`rpg-btn relative ${isOpen ? 'rpg-btn-gold' : 'rpg-btn-slate'} ${sizeClass} shrink-0 p-0`}
  >
    <PixelUiIcon name="chat" size={16} />
    {unreadCount > 0 && (
      <span
        data-testid="ingame-chat-unread"
        className="absolute -right-1.5 -top-1.5 inline-flex min-w-[16px] items-center justify-center rounded-sm border border-[#F0C66A]/80 bg-[#B9383E] px-1 font-pixel-hud text-[10px] leading-tight text-[#FFFDF7]"
      >
        {unreadCount > 99 ? '99+' : unreadCount}
      </span>
    )}
  </button>
);

interface OnlineRoomChatProps {
  variant: 'lobby' | 'ingame';
  messages: OnlineRoomChatMessage[];
  localPlayerId: string;
  onSendMessage: (text: string) => void;
  externalOpen?: boolean;
  onExternalClose?: () => void;
  hideFloatingToggle?: boolean;
}

function formatMessageTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const OnlineRoomChat: React.FC<OnlineRoomChatProps> = ({
  variant,
  messages,
  localPlayerId,
  onSendMessage,
  externalOpen,
  onExternalClose,
  hideFloatingToggle = false,
}) => {
  const [draft, setDraft] = useState('');
  const [internalOpen, setInternalOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preview, setPreview] = useState<OnlineRoomChatMessage | null>(null);

  const isControlled = externalOpen !== undefined;
  const isOpen = isControlled ? externalOpen : internalOpen;

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSeenIdRef = useRef<string | null>(null);
  const initializedRef = useRef(false);
  const previewTimerRef = useRef<number | null>(null);

  const closePanel = () => {
    setEmojiOpen(false);
    if (isControlled) {
      onExternalClose?.();
    } else {
      setInternalOpen(false);
    }
  };

  // Auto-scroll chat list to the newest message
  useEffect(() => {
    if (variant === 'ingame' && !isOpen) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isOpen, variant]);

  // Clear preview & internal unread when panel opens
  useEffect(() => {
    if (variant !== 'ingame' || !isOpen) return;
    setUnreadCount(0);
    setPreview(null);
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  }, [isOpen, variant]);

  // Track unread badge and transient non-blocking preview when in-game chat is collapsed
  useEffect(() => {
    if (variant !== 'ingame') return;
    if (messages.length === 0) {
      lastSeenIdRef.current = null;
      return;
    }
    const latest = messages[messages.length - 1];
    if (!initializedRef.current) {
      initializedRef.current = true;
      lastSeenIdRef.current = latest.id;
      return;
    }
    if (latest.id === lastSeenIdRef.current) return;

    const prevIndex = lastSeenIdRef.current
      ? messages.findIndex((m) => m.id === lastSeenIdRef.current)
      : -1;
    const newItems =
      prevIndex >= 0 ? messages.slice(prevIndex + 1) : [latest];
    lastSeenIdRef.current = latest.id;

    if (isOpen) return;
    const foreign = newItems.filter((m) => m.playerId !== localPlayerId);
    if (foreign.length === 0) return;

    if (!isControlled) {
      setUnreadCount((count) => Math.min(99, count + foreign.length));
    }
    setPreview(foreign[foreign.length - 1]);
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
    }
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      setPreview(null);
    }, 3500);
  }, [messages, isOpen, isControlled, localPlayerId, variant]);

  useEffect(() => {
    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, []);

  // Close emoji picker or floating panel on Escape
  useEffect(() => {
    if (!emojiOpen && !(variant === 'ingame' && isOpen)) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (emojiOpen) {
        setEmojiOpen(false);
        return;
      }
      if (variant === 'ingame' && isOpen) {
        closePanel();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [emojiOpen, isOpen, variant]);

  const handleToggleInternal = () => {
    setInternalOpen((prev) => !prev);
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraft((prev) => {
      if (prev.length + emoji.length > 200) return prev;
      return `${prev}${emoji}`;
    });
    setEmojiOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed.slice(0, 200));
    setDraft('');
    setEmojiOpen(false);
  };

  const renderMessageList = (heightClass: string) => (
    <div
      ref={listRef}
      data-testid={variant === 'lobby' ? 'online-lobby-chat-list' : 'ingame-chat-list'}
      className={`${heightClass} overflow-y-auto space-y-2 pr-1`}
    >
      {messages.length === 0 ? (
        <p className="py-3 text-center font-pixel-body text-xs text-[#9EB2D4]">
          Sin mensajes aún.
        </p>
      ) : (
        messages.map((msg) => {
          const isSelf = msg.playerId === localPlayerId;
          return (
            <div
              key={msg.id}
              data-testid={`chat-msg-${msg.id}`}
              className="flex items-start gap-2 border border-[#27395A] bg-[#0D1324]/85 px-2.5 py-1.5"
            >
              <AvatarPortrait avatarId={msg.avatarId} size={18} alt="" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`truncate font-pixel-body text-xs font-bold ${
                      isSelf ? 'text-[#F0C66A]' : 'text-[#77D8D5]'
                    }`}
                  >
                    {msg.playerName}
                  </span>
                  <span className="shrink-0 font-pixel-hud text-[10px] text-[#8993A8]">
                    {formatMessageTime(msg.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 break-words font-pixel-body text-xs leading-snug text-[#F2E8D5]">
                  {msg.text}
                </p>
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  const renderForm = (compact: boolean) => (
    <form onSubmit={handleSubmit} className="relative mt-2.5 flex items-center gap-1.5">
      {emojiOpen && (
        <div
          data-testid="chat-emoji-picker"
          role="dialog"
          aria-label="Selector de emojis"
          className="absolute bottom-full left-0 z-50 mb-1.5 grid grid-cols-5 gap-1 border-2 border-[#394D70] bg-[#0F162A] p-1.5 shadow-xl"
        >
          {CHAT_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleInsertEmoji(emoji)}
              className="flex h-8 w-8 items-center justify-center rounded-sm border border-transparent text-base leading-none hover:border-[#F0C66A]/70 hover:bg-[#1E2B4A]"
              aria-label={`Emoji ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        data-testid={variant === 'lobby' ? 'online-chat-emoji-btn' : 'ingame-chat-emoji-btn'}
        aria-label="Insertar emoji"
        aria-expanded={emojiOpen}
        onClick={() => setEmojiOpen((prev) => !prev)}
        className={`rpg-btn ${emojiOpen ? 'rpg-btn-gold' : 'rpg-btn-slate'} shrink-0 p-0 text-sm leading-none ${
          compact ? 'h-9 w-9' : 'h-10 w-10'
        }`}
      >
        😀
      </button>
      <input
        ref={inputRef}
        type="text"
        maxLength={200}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        placeholder="Escribe un mensaje..."
        data-testid={variant === 'lobby' ? 'online-chat-input' : 'ingame-chat-input'}
        aria-label="Mensaje de chat"
        className={`rpg-input min-w-0 flex-1 px-2.5 font-pixel-body text-xs sm:text-sm ${
          compact ? 'h-9' : 'h-10'
        }`}
      />
      <button
        type="submit"
        disabled={draft.trim().length === 0}
        data-testid={variant === 'lobby' ? 'online-chat-send-btn' : 'ingame-chat-send-btn'}
        className={`rpg-btn rpg-btn-gold shrink-0 px-3 font-pixel-body text-xs font-bold disabled:opacity-50 ${
          compact ? 'min-h-[36px]' : 'min-h-[40px]'
        }`}
      >
        Enviar
      </button>
    </form>
  );

  if (variant === 'lobby') {
    return (
      <section
        data-testid="online-lobby-chat"
        aria-label="Chat de sala"
        className="rpg-panel mt-5 p-4 sm:p-5"
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="font-pixel-title text-xs sm:text-sm text-[#F0C66A] px-text-shadow">
            CHAT DE SALA
          </h2>
          <span className="font-pixel-hud text-xs text-[#9EB2D4]">
            {messages.length}
          </span>
        </div>
        {renderMessageList('h-[190px] sm:h-[210px]')}
        {renderForm(false)}
      </section>
    );
  }

  return (
    <>
      {!hideFloatingToggle && (
        <div className="fixed top-[66px] right-3 sm:right-4 z-30">
          <OnlineChatHeaderButton
            isOpen={isOpen}
            unreadCount={unreadCount}
            onClick={handleToggleInternal}
            sizeClass="min-h-[36px] px-2.5 py-1"
          />
        </div>
      )}

      {!isOpen && preview && (
        <div
          data-testid="ingame-chat-preview"
          className={`pointer-events-none fixed right-3 sm:right-4 z-30 max-w-[230px] truncate border border-[#394D70] bg-[#0D1324]/92 px-2.5 py-1 font-pixel-body text-[11px] text-[#F2E8D5] ${
            hideFloatingToggle ? 'top-[92px] sm:top-[56px]' : 'top-[108px]'
          }`}
        >
          <span className="font-bold text-[#77D8D5]">{preview.playerName}:</span>{' '}
          {preview.text}
        </div>
      )}

      {isOpen && (
        <div
          className={`fixed right-3 sm:right-4 z-40 w-[min(320px,calc(100vw-24px))] ${
            hideFloatingToggle ? 'top-[92px] sm:top-[56px]' : 'top-[108px]'
          }`}
        >
          <section
            data-testid="ingame-chat-panel"
            aria-label="Chat de partida"
            className="rpg-panel w-full bg-[#10162B]/94 p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-pixel-title text-[11px] text-[#F0C66A]">
                CHAT
              </span>
              <button
                type="button"
                onClick={closePanel}
                aria-label="Cerrar chat"
                className="rpg-btn rpg-btn-slate h-7 w-7 p-0 text-xs font-bold"
              >
                ✕
              </button>
            </div>
            {renderMessageList('max-h-[min(200px,32vh)]')}
            {renderForm(true)}
          </section>
        </div>
      )}
    </>
  );
};
