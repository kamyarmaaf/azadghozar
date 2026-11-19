'use client';

import { useEffect, useState } from 'react';
import { getPublicConfiguration, peekPublicConfiguration, subscribePublicConfiguration, type PublicConfiguration } from '@/lib/operations-api';

export function usePublicConfigurationState() {
  const [configuration, setConfiguration] = useState<PublicConfiguration | null>(peekPublicConfiguration);
  const [settled, setSettled] = useState(Boolean(configuration));
  useEffect(() => {
    let active = true;
    let version = 0;
    const load = () => {
      const request = ++version;
      void getPublicConfiguration().then((data) => {
        if (active && request === version) setConfiguration(data);
      }).catch(() => {}).finally(() => {
        if (active && request === version) setSettled(true);
      });
    };
    const unsubscribe = subscribePublicConfiguration(load);
    load();
    return () => { active = false; version++; unsubscribe(); };
  }, []);
  return { configuration, settled };
}

export function usePublicConfiguration() {
  return usePublicConfigurationState().configuration;
}
