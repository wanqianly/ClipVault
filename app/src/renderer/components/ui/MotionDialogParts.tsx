import * as React from 'react';
import { motion, useIsPresent, type HTMLMotionProps, type Transition } from 'motion/react';
import { cn } from '@/lib/utils';

interface MotionDialogBackdropProps {
  className?: string;
  transition?: Transition;
}

/**
 * Exit-aware dialog backdrop rendered inside `<Dialog.Portal forceMount>`.
 * Uses `useIsPresent()` instead of stale closed-over `open` props so pointer/wheel
 * events unlock at 0ms while keeping `pointer-events-auto` active when open.
 */
export function MotionDialogBackdrop({ className, transition }: MotionDialogBackdropProps) {
  const isPresent = useIsPresent();
  return (
    <motion.div
      aria-hidden="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={transition}
      className={cn(className, isPresent ? 'pointer-events-auto' : 'pointer-events-none')}
    />
  );
}

/**
 * Exit-aware dialog shell used as `<Dialog.Content asChild>` child.
 * Immediately drops pointer-events via both CSS class and inline style when
 * `AnimatePresence` starts exiting so underlying lists can scroll at 0ms.
 */
export const MotionDialogShell = React.forwardRef<HTMLDivElement, HTMLMotionProps<'div'>>(
  function MotionDialogShell({ className, style, ...props }, ref) {
    const isPresent = useIsPresent();
    return (
      <motion.div
        ref={ref}
        {...props}
        style={
          isPresent
            ? style
            : ({ ...style, pointerEvents: 'none' } as HTMLMotionProps<'div'>['style'])
        }
        className={cn(className, !isPresent && 'pointer-events-none')}
      />
    );
  }
);
