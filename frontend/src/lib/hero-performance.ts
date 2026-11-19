export function allowsHero3D({ width, reducedMotion, saveData, effectiveType }: {
  width: number;
  reducedMotion: boolean;
  saveData: boolean;
  effectiveType?: string;
}) {
  return width >= 1024 && !reducedMotion && !saveData && !['slow-2g', '2g', '3g'].includes(effectiveType || '');
}
