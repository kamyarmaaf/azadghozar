'use client';
import { useEffect, useState } from 'react';

export function useOtpCountdown() {
  const [deadline, setDeadline] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0) window.clearInterval(timer);
    };
    const timer = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(timer);
  }, [deadline]);
  return { seconds, start: (duration: number) => {
    setSeconds(Math.max(0, duration));
    setDeadline(Date.now() + Math.max(0, duration) * 1000);
  } };
}
