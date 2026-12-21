import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { KeyframeItem } from '@/lib/api';
import { safeMediaSrc } from '@/lib/utils';

interface ReadingKeyframeLightboxProps {
  frame: KeyframeItem | null;
  contactSheetPath?: string;
  onClose: () => void;
  onSetCover: (frame: KeyframeItem) => void;
}

export const ReadingKeyframeLightbox = React.memo(function ReadingKeyframeLightbox({
  frame,
  contactSheetPath,
  onClose,
  onSetCover,
}: ReadingKeyframeLightboxProps) {
  return (
    <AnimatePresence>
      {frame && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-black/88 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-3 cursor-zoom-out"
        >
          <img
            src={safeMediaSrc(frame.src)}
            alt={frame.caption || ''}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[82vh] rounded-[14px] object-contain shadow-2xl border border-white/15 cursor-default"
          />
          <div className="flex items-center gap-3 flex-wrap justify-center text-[13px] text-white/90">
            {frame.timestamp && (
              <span className="font-mono-num px-2 py-0.5 rounded-full bg-white/15">
                {frame.timestamp}
              </span>
            )}
            {frame.caption && <span>{frame.caption}</span>}
            {frame.src && frame.src !== contactSheetPath && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSetCover(frame);
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[11.5px] font-semibold cursor-pointer hover:opacity-92"
              >
                设为卡片封面
              </button>
            )}
            <span className="text-white/50 text-[11.5px]">点击空白处或按 Esc 关闭</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
