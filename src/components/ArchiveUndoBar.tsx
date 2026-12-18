import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Archive } from 'lucide-react';

interface ArchiveUndoBarProps {
  title: string;
  onUndo: () => void;
  onDismiss: () => void;
}

/** Short "Archived. Undo" bar shown after a task is archived. Hides itself after a few seconds. */
export default function ArchiveUndoBar({ title, onUndo, onDismiss }: ArchiveUndoBarProps) {
  // Keep the latest callback without restarting the timer on every re-render.
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current(), 6000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className="fixed bottom-safe-4 left-4 right-28 z-50 flex items-center justify-between gap-3 rounded-2xl bg-neutral-900/95 text-white pl-4 pr-2 py-2.5 text-xs shadow-xl backdrop-blur-sm"
      role="status"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Archive size={15} className="text-amber-400 shrink-0" />
        <span className="truncate">
          Archived <span className="font-semibold">"{title}"</span>
        </span>
      </div>
      <button
        type="button"
        onClick={onUndo}
        className="shrink-0 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-amber-300 transition-colors"
      >
        Undo
      </button>
    </motion.div>
  );
}
