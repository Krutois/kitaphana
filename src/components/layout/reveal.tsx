"use client";
import { useEffect } from "react";
import { motion, useAnimate, useReducedMotion } from "motion/react";
export function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  useEffect(() => {
    if (!scope.current) return;
    const animation = animate(
      scope.current,
      reduced ? { opacity: 1, y: 0 } : { opacity: [0, 1], y: [12, 0] },
      { duration: reduced ? 0 : 0.35 },
    );
    return () => animation.stop();
  }, [animate, reduced, scope]);
  return (
    <motion.div ref={scope} className={className} initial={false}>
      {children}
    </motion.div>
  );
}
