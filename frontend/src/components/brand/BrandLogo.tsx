import { OptimizedImage } from '@/components/ui/optimized-image';

export function BrandLogo({ className, priority = false, alt = 'لوگوی رسمی آزادگذر' }: {
  className?: string;
  priority?: boolean;
  alt?: string;
}) {
  return <OptimizedImage src="/images/brand/azadgozar-mark.webp" alt={alt} width={448} height={171} unoptimized priority={priority} className={className} />;
}
