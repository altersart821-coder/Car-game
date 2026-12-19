import React, { useEffect, useRef, useState } from 'react';
import { ArrowBigUp, CornerDownLeft, Delete, Keyboard, X } from 'lucide-react';

type KeyboardLayout = 'letters' | 'numbers' | 'symbols';
type ShiftMode = 'off' | 'once' | 'caps';

interface InGameKeyboardProps {
  visible: boolean;
  value: string;
  maxLength?: number;
  targetLabel: string;
  compact?: boolean;
  onChange: (nextValue: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const NUMBER_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
  ['.', ',', '?', '!', "'", '_'],
];

const SYMBOL_ROWS = [
  ['[', ']', '{', '}', '#', '%', '^', '*', '+', '='],
  ['_', '\\', '|', '~', '<', '>', '`', '(', ')', '/'],
  ['.', ',', '?', '!', "'", ':'],
];

export const InGameKeyboard: React.FC<InGameKeyboardProps> = ({
  visible,
  value,
  maxLength = 200,
  targetLabel,
  compact = false,
  onChange,
  onSubmit,
  onClose,
}) => {
  const [layout, setLayout] = useState<KeyboardLayout>('letters');
  const [shiftMode, setShiftMode] = useState<ShiftMode>('off');
  const valueRef = useRef(value);
  valueRef.current = value;

  const holdDelayRef = useRef<number | null>(null);
  const holdRepeatRef = useRef<number | null>(null);
  const backspaceRepeatedRef = useRef(false);

  const clearBackspaceRepeat = () => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdRepeatRef.current !== null) {
      window.clearInterval(holdRepeatRef.current);
      holdRepeatRef.current = null;
    }
  };

  useEffect(() => {
    if (!visible) {
      clearBackspaceRepeat();
    }
    return () => clearBackspaceRepeat();
  }, [visible]);

  if (!visible) return null;

  const insertText = (char: string) => {
    const cur = valueRef.current;
    if (cur.length >= maxLength) return;
    const next = (cur + char).slice(0, maxLength);
    valueRef.current = next;
    onChange(next);
    if (layout === 'letters' && shiftMode === 'once') {
      setShiftMode('off');
    }
  };

  const handleBackspaceOne = () => {
    const cur = valueRef.current;
    if (!cur) return;
    const next = cur.slice(0, -1);
    valueRef.current = next;
    onChange(next);
  };

  const startBackspaceHold = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    clearBackspaceRepeat();
    backspaceRepeatedRef.current = false;
    holdDelayRef.current = window.setTimeout(() => {
      backspaceRepeatedRef.current = true;
      handleBackspaceOne();
      holdRepeatRef.current = window.setInterval(() => {
        handleBackspaceOne();
      }, 65);
    }, 380);
  };

  const stopBackspaceHold = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    clearBackspaceRepeat();
  };

  const handleShiftPress = () => {
    setShiftMode((prev) => (prev === 'off' ? 'once' : prev === 'once' ? 'caps' : 'off'));
  };

  const isUpper = shiftMode !== 'off';
  const keyBaseClass = compact
    ? 'h-8 text-xs font-bold rounded-lg'
    : 'h-9 sm:h-10 text-sm font-bold rounded-lg';

  return (
    <div
      data-testid="in-game-keyboard"
      role="region"
      aria-label="In-Game Keyboard"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-x-0 bottom-0 z-[60] pointer-events-auto bg-[#070b13]/98 border-t border-cyan-500/45 shadow-[0_-12px_36px_rgba(0,0,0,0.75)] px-1.5 sm:px-3 pt-1.5 pb-2 select-none"
    >
      <div className="max-w-2xl mx-auto space-y-1.5">
        {/* Live Preview & Header Strip */}
        <div className="flex items-center gap-1.5 px-1">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0e1626] border border-slate-700/90 flex-1 min-w-0">
            <Keyboard className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-[10px] font-black uppercase tracking-wider text-cyan-300 shrink-0 truncate max-w-[110px]">
              {targetLabel}:
            </span>
            <span
              data-testid="keyboard-preview-text"
              className="text-xs text-white truncate flex-1 font-medium"
            >
              {value || <span className="text-slate-500">Tap keys below to type...</span>}
            </span>
            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
              {value.length}/{maxLength}
            </span>
          </div>
          <button
            type="button"
            data-testid="kb-close"
            aria-label="Hide Keyboard"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Hide</span>
          </button>
        </div>

        {/* Row 1 */}
        {layout === 'letters' && (
          <div className="grid grid-cols-10 gap-1">
            {LETTER_ROWS[0].map((ch) => {
              const disp = isUpper ? ch.toUpperCase() : ch;
              return (
                <button
                  key={ch}
                  type="button"
                  data-testid={`kb-key-${ch}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={() => insertText(disp)}
                  className={`${keyBaseClass} bg-[#182235] hover:bg-[#23324d] active:bg-cyan-500 active:text-slate-950 border border-slate-700/80 text-white cursor-pointer transition-colors`}
                >
                  {disp}
                </button>
              );
            })}
          </div>
        )}

        {layout !== 'letters' && (
          <div className="grid grid-cols-10 gap-1">
            {(layout === 'numbers' ? NUMBER_ROWS[0] : SYMBOL_ROWS[0]).map((ch) => (
              <button
                key={ch}
                type="button"
                data-testid={`kb-key-${ch}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={() => insertText(ch)}
                className={`${keyBaseClass} bg-[#182235] hover:bg-[#23324d] active:bg-cyan-500 active:text-slate-950 border border-slate-700/80 text-white cursor-pointer transition-colors`}
              >
                {ch}
              </button>
            ))}
          </div>
        )}

        {/* Row 2 */}
        {layout === 'letters' ? (
          <div className="grid grid-cols-9 gap-1 px-3 sm:px-5">
            {LETTER_ROWS[1].map((ch) => {
              const disp = isUpper ? ch.toUpperCase() : ch;
              return (
                <button
                  key={ch}
                  type="button"
                  data-testid={`kb-key-${ch}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={() => insertText(disp)}
                  className={`${keyBaseClass} bg-[#182235] hover:bg-[#23324d] active:bg-cyan-500 active:text-slate-950 border border-slate-700/80 text-white cursor-pointer transition-colors`}
                >
                  {disp}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-10 gap-1">
            {(layout === 'numbers' ? NUMBER_ROWS[1] : SYMBOL_ROWS[1]).map((ch, idx) => (
              <button
                key={`${ch}-${idx}`}
                type="button"
                data-testid={`kb-key-sym-${idx}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={() => insertText(ch)}
                className={`${keyBaseClass} bg-[#182235] hover:bg-[#23324d] active:bg-cyan-500 active:text-slate-950 border border-slate-700/80 text-white cursor-pointer transition-colors`}
              >
                {ch}
              </button>
            ))}
          </div>
        )}

        {/* Row 3 */}
        <div className="flex items-center gap-1">
          {layout === 'letters' ? (
            <button
              type="button"
              data-testid="kb-shift"
              aria-label={shiftMode === 'caps' ? 'Caps Lock On' : shiftMode === 'once' ? 'Shift Active' : 'Shift Off'}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={handleShiftPress}
              className={`${keyBaseClass} px-2.5 sm:px-3.5 flex items-center justify-center gap-1 border cursor-pointer shrink-0 ${
                shiftMode === 'caps'
                  ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                  : shiftMode === 'once'
                    ? 'bg-emerald-500/85 border-emerald-300 text-slate-950'
                    : 'bg-[#121a2b] hover:bg-[#1e2a44] border-slate-700 text-slate-200'
              }`}
            >
              <ArrowBigUp className="w-4 h-4" />
              <span className="text-[10px] font-black uppercase">
                {shiftMode === 'caps' ? 'CAPS' : 'Shift'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="kb-mode-symbols"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => setLayout(layout === 'numbers' ? 'symbols' : 'numbers')}
              className={`${keyBaseClass} px-2.5 sm:px-3 bg-[#121a2b] hover:bg-[#1e2a44] border border-slate-700 text-cyan-300 text-xs font-black cursor-pointer shrink-0`}
            >
              {layout === 'numbers' ? '#+=' : '123'}
            </button>
          )}

          <div className={`grid flex-1 gap-1 ${layout === 'letters' ? 'grid-cols-7' : 'grid-cols-6'}`}>
            {(layout === 'letters'
              ? LETTER_ROWS[2]
              : layout === 'numbers'
                ? NUMBER_ROWS[2]
                : SYMBOL_ROWS[2]
            ).map((ch, idx) => {
              const disp = layout === 'letters' && isUpper ? ch.toUpperCase() : ch;
              return (
                <button
                  key={`${ch}-${idx}`}
                  type="button"
                  data-testid={layout === 'letters' ? `kb-key-${ch}` : `kb-key-row3-${idx}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={() => insertText(disp)}
                  className={`${keyBaseClass} bg-[#182235] hover:bg-[#23324d] active:bg-cyan-500 active:text-slate-950 border border-slate-700/80 text-white cursor-pointer transition-colors`}
                >
                  {disp}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="kb-backspace"
            aria-label="Backspace"
            onPointerDown={startBackspaceHold}
            onPointerUp={stopBackspaceHold}
            onPointerCancel={stopBackspaceHold}
            onPointerLeave={stopBackspaceHold}
            onClick={() => {
              if (!backspaceRepeatedRef.current) {
                handleBackspaceOne();
              }
              backspaceRepeatedRef.current = false;
            }}
            className={`${keyBaseClass} px-3 sm:px-4 bg-[#121a2b] hover:bg-rose-900/70 active:bg-rose-600 border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer shrink-0`}
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        {/* Row 4: Mode Switch, Space, Punctuation, Send */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="kb-mode-toggle"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => setLayout((prev) => (prev === 'letters' ? 'numbers' : 'letters'))}
            className={`${keyBaseClass} px-3 bg-[#121a2b] hover:bg-[#1e2a44] border border-slate-700 text-cyan-300 text-xs font-black cursor-pointer shrink-0`}
          >
            {layout === 'letters' ? '123' : 'ABC'}
          </button>

          <button
            type="button"
            data-testid="kb-key-comma"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => insertText(',')}
            className={`${keyBaseClass} px-3 bg-[#182235] hover:bg-[#23324d] border border-slate-700/80 text-slate-200 cursor-pointer shrink-0`}
          >
            ,
          </button>

          <button
            type="button"
            data-testid="kb-space"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => insertText(' ')}
            className={`${keyBaseClass} flex-1 bg-[#1b273d] hover:bg-[#243452] active:bg-cyan-500 active:text-slate-950 border border-slate-700 text-slate-300 text-xs font-bold uppercase tracking-widest cursor-pointer`}
          >
            Space
          </button>

          <button
            type="button"
            data-testid="kb-key-period"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => insertText('.')}
            className={`${keyBaseClass} px-3 bg-[#182235] hover:bg-[#23324d] border border-slate-700/80 text-slate-200 cursor-pointer shrink-0`}
          >
            .
          </button>

          <button
            type="button"
            data-testid="kb-enter-send"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => {
              if (valueRef.current.trim()) {
                onSubmit();
              }
            }}
            className={`${keyBaseClass} px-3.5 sm:px-5 bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer shrink-0`}
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </div>
      </div>
    </div>
  );
};
