import type { ReactNode } from 'react';
import { motion, type Transition, type Variants } from 'motion/react';

export type ScreenTransitionDirection = 'forward' | 'back' | 'fade';

export const ARCADE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const SCREEN_TRANSITION_DURATION = 0.22;

export const MICRO_INTERACTION_TRANSITION: Transition = {
  duration: 0.12,
  ease: ARCADE_EASE,
};

export const ACTIVE_INDICATOR_SPRING: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 36,
};

export const STAGGER_CONTAINER_VARIANTS: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.035,
      delayChildren: 0.02,
    },
  },
};

export const STAGGER_ITEM_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.18,
      ease: ARCADE_EASE,
    },
  },
};

export function getStaggerItemDelay(index: number): number {
  return Math.min(index * 0.035, 0.25);
}

const SCREEN_VARIANTS: Variants = {
  initial: (direction: ScreenTransitionDirection) => {
    if (direction === 'forward') {
      return { opacity: 0, x: 24 };
    }
    if (direction === 'back') {
      return { opacity: 0, x: -24 };
    }
    return { opacity: 0, scale: 0.98 };
  },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      duration: SCREEN_TRANSITION_DURATION,
      ease: ARCADE_EASE,
    },
  },
  exit: (direction: ScreenTransitionDirection) => {
    if (direction === 'forward') {
      return {
        opacity: 0,
        x: -16,
        transition: { duration: 0.18, ease: ARCADE_EASE },
      };
    }
    if (direction === 'back') {
      return {
        opacity: 0,
        x: 16,
        transition: { duration: 0.18, ease: ARCADE_EASE },
      };
    }
    return {
      opacity: 0,
      scale: 0.98,
      transition: { duration: 0.16, ease: ARCADE_EASE },
    };
  },
};

export interface ScreenTransitionProps {
  direction?: ScreenTransitionDirection;
  disableMotion?: boolean;
  className?: string;
  children: ReactNode;
}

export function ScreenTransition({
  direction = 'fade',
  disableMotion = false,
  className = 'w-full min-h-screen',
  children,
}: ScreenTransitionProps) {
  if (disableMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      custom={direction}
      variants={SCREEN_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      className={className}
    >
      {children}
    </motion.div>
  );
}
