'use client';

import { usePublicConfigurationState } from '@/hooks/use-public-configuration';
import { HeroSlider } from './HeroSlider';

export function ReferenceHero() {
  const { configuration, settled } = usePublicConfigurationState();
  const banners = configuration?.banners.filter(banner => banner.image || banner.video);
  return <HeroSlider
    key={banners?.map(({ id }) => id).join(',') || 'default'}
    banners={banners}
    allow3D={settled}
    footerFadeColor="#f8f7f3"
    footerFadeTransitionMs={600}
  />;
}
