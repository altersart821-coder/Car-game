import React from 'react';
import { X } from 'lucide-react';

interface ModalCloseButtonProps {
  onClose: () => void;
  label?: string;
}

export const ModalCloseButton: React.FC<ModalCloseButtonProps> = ({
  onClose,
  label = 'Close Panel',
}) => (
  <button
    type="button"
    data-testid="modal-close"
    onPointerDown={(e) => e.stopPropagation()}
    onTouchStart={(e) => e.stopPropagation()}
    onClick={(e) => {
      e.stopPropagation();
      onClose();
    }}
    aria-label={label}
    title={label}
    className="shrink-0 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 border-2 border-rose-200/90 text-white font-black text-xs cursor-pointer shadow-lg transition-transform select-none"
  >
    <X className="w-4 h-4 shrink-0 stroke-[3]" />
    <span>Close</span>
  </button>
);
