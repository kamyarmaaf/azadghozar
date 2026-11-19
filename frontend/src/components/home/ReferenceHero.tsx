'use client';

import { usePublicConfiguration } from '@/hooks/use-public-configuration';
import { HeroSlider } from './HeroSlider';

export function ReferenceHero() {
  const banners = usePublicConfiguration()?.banners.filter(banner => banner.image || banner.video);
  return <HeroSlider
    key={banners?.map(({ id }) => id).join(',') || 'default'}
    banners={banners}
    footerFadeColor="#f8f7f3"
    footerFadeTransitionMs={600}
  />;
}
