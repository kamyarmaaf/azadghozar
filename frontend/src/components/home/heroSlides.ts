import type { LucideIcon } from 'lucide-react';
import { BadgeCheck, Fingerprint, Gavel, Sparkles } from 'lucide-react';
import type { PageId } from '@/stores/navigation';
import heroModelAssets from '@/lib/hero-model-assets.json';

export type HeroVisual = 'identity' | 'smart-id' | 'auction' | 'dealers';
export type HeroCarKind = 'executive-sedan' | 'grand-tourer' | 'premium-suv' | 'luxury-coupe';

export interface HeroCarConfig {
  id: string;
  kind: HeroCarKind;
  color: string;
  accentColor: string;
  modelPath: string;
  modelLabel: string;
  colorLabel: string;
  fallbackImage: string;
  fallbackSrcSet: string;
  fallbackAlt: string;
}

interface HeroAction {
  label: string;
  page: PageId;
}

export interface HeroSlideData {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  number: string;
  visual: HeroVisual;
  icon: LucideIcon;
  car: HeroCarConfig;
  primaryAction: HeroAction;
  secondaryAction?: HeroAction;
}

export const heroSlides: HeroSlideData[] = [
  {
    id: 'intro',
    eyebrow: 'معرفی آزادگذر',
    title: 'آزادگذر؛ فراتر از یک انتخاب',
    description: '',
    number: '۰۱',
    visual: 'identity',
    icon: Sparkles,
    car: {
      id: 'obsidian-executive',
      kind: 'executive-sedan',
      color: '#080b0e',
      accentColor: '#20272d',
      modelPath: heroModelAssets.mercedes.path,
      modelLabel: 'Mercedes-Benz S-Class',
      colorLabel: 'OBSIDIAN BLACK',
      fallbackImage: '/images/hero-light-3d/assets/mercedes-1440.webp',
      fallbackSrcSet: '/images/hero-light-3d/assets/mercedes-640.webp 640w, /images/hero-light-3d/assets/mercedes-960.webp 960w, /images/hero-light-3d/assets/mercedes-1440.webp 1440w',
      fallbackAlt: 'مرسدس بنز S-Class مشکی آزادگذر',
    },
    primaryAction: { label: 'آشنایی با آزادگذر', page: 'about' },
  },
  {
    id: 'smart-id',
    eyebrow: 'شناسنامه هوشمند خودرو',
    title: 'تمام اطلاعات خودروی شما، در یک هویت دیجیتال ماندگار',
    description: 'همیشه همراه، همیشه در دسترس.',
    number: '۰۲',
    visual: 'smart-id',
    icon: Fingerprint,
    car: {
      id: 'navy-grand-tourer',
      kind: 'grand-tourer',
      color: '#0c2941',
      accentColor: '#1d4868',
      modelPath: heroModelAssets.bentley.path,
      modelLabel: 'Bentley Continental GT',
      colorLabel: 'MIDNIGHT NAVY',
      fallbackImage: '/images/hero-light-3d/assets/bentley-1440.webp',
      fallbackSrcSet: '/images/hero-light-3d/assets/bentley-640.webp 640w, /images/hero-light-3d/assets/bentley-960.webp 960w, /images/hero-light-3d/assets/bentley-1440.webp 1440w',
      fallbackAlt: 'بنتلی Continental GT سرمه‌ای با شناسنامه هوشمند',
    },
    primaryAction: { label: 'کشف شناسنامه هوشمند', page: 'smart-id' },
  },
  {
    id: 'auction',
    eyebrow: 'مزایده آنلاین خودرو',
    title: 'فرصت‌های خاص، در رقابتی هوشمندانه',
    description: 'مزایده‌های خودرو را ببینید و در زمان برگزاری پیشنهاد خود را ثبت کنید.',
    number: '۰۳',
    visual: 'auction',
    icon: Gavel,
    car: {
      id: 'pearl-premium-suv',
      kind: 'premium-suv',
      color: '#f4f4f1',
      accentColor: '#d9dcdd',
      modelPath: heroModelAssets.rolls.path,
      modelLabel: 'Rolls-Royce Ghost',
      colorLabel: 'PEARL WHITE',
      fallbackImage: '/images/hero-light-3d/assets/rolls-1440.webp',
      fallbackSrcSet: '/images/hero-light-3d/assets/rolls-640.webp 640w, /images/hero-light-3d/assets/rolls-960.webp 960w, /images/hero-light-3d/assets/rolls-1440.webp 1440w',
      fallbackAlt: 'رولزرویس Ghost سفید در مزایده آنلاین',
    },
    primaryAction: { label: 'مشاهده صفحه مزایده', page: 'auction' },
  },
  {
    id: 'dealers',
    eyebrow: 'شبکه حرفه‌ای آزادگذر',
    title: 'اعتبار در همکاری، اطمینان در انتخاب',
    description: 'نمایندگان معتبر خودرو را بشناسید و به شبکه حرفه‌ای همکاری آزادگذر بپیوندید.',
    number: '۰۴',
    visual: 'dealers',
    icon: BadgeCheck,
    car: {
      id: 'graphite-luxury-coupe',
      kind: 'luxury-coupe',
      color: '#6f7478',
      accentColor: '#9da1a4',
      modelPath: heroModelAssets.porsche.path,
      modelLabel: 'Porsche 911 Carrera 4S',
      colorLabel: 'GRAPHITE GREY',
      fallbackImage: '/images/hero-light-3d/assets/porsche-1440.webp',
      fallbackSrcSet: '/images/hero-light-3d/assets/porsche-640.webp 640w, /images/hero-light-3d/assets/porsche-960.webp 960w, /images/hero-light-3d/assets/porsche-1440.webp 1440w',
      fallbackAlt: 'پورشه 911 طوسی نمایندگان آزادگذر',
    },
    primaryAction: { label: 'مشاهده نمایندگان', page: 'dealerships' },
    secondaryAction: { label: 'درخواست همکاری', page: 'contact' },
  },
];
