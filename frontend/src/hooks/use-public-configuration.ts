'use client';

import { useEffect, useState } from 'react';
import { getPublicConfiguration, subscribePublicConfiguration, type PublicConfiguration } from '@/lib/operations-api';

export function usePublicConfiguration() {
  const [configuration, setConfiguration] = useState<PublicConfiguration | null>(null);
  useEffect(() => {
    let active = true;
    let version = 0;
    const load = () => {
      const request = ++version;
      void getPublicConfiguration().then((data) => {
        if (active && request === version) setConfiguration(data);
      }).catch(() => {});
    };
    const unsubscribe = subscribePublicConfiguration(load);
    load();
    return () => { active = false; version++; unsubscribe(); };
  }, []);
  return configuration;
}
