'use client';

import { Target, Eye, Heart, ShieldCheck, Award, Users, Building2, CheckCircle2, Loader2 } from 'lucide-react';
import { fetchAboutPage, type AboutStatisticIcon, type AboutTrustIcon } from '@/lib/about-api';
import { resolveMediaUrl } from '@/lib/api';
import { usePublishedPage } from '@/hooks/use-published-page';
import { toPersianNumber } from '@/lib/utils';
import { useNavigation } from '@/stores/navigation';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const statisticIcons = { listing: CheckCircle2, agency: Building2, gallery: Award, users: Users } satisfies Record<AboutStatisticIcon, typeof Users>;
const trustIcons = { verified: ShieldCheck, support: Users, guarantee: Award, inspection: CheckCircle2 } satisfies Record<AboutTrustIcon, typeof Users>;

export function AboutPage() {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const { data: page, loading, error, reload } = usePublishedPage(fetchAboutPage);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-6">
        <Button variant="ghost" className="mb-5" onClick={() => navigateTo('home')}>خانه / درباره ما</Button>
        {loading ? <p role="status" className="flex items-center justify-center gap-2 py-20"><Loader2 className="size-5 animate-spin" />در حال دریافت اطلاعات...</p> : error || !page ? (
          <Card role="alert" className="p-8 text-center"><h1 className="mb-3 text-xl font-bold">درباره ما</h1><p className="mb-4 text-sm text-muted-foreground">{error || 'محتوای این صفحه هنوز منتشر نشده است.'}</p><Button variant="outline" onClick={reload}>تلاش دوباره</Button></Card>
        ) : <>
          <section className="relative mb-10 overflow-hidden rounded-2xl bg-gradient-brand p-8 text-white md:p-12">
            {page.hero_image_url && <OptimizedImage src={resolveMediaUrl(page.hero_image_url)} alt="" fill className="object-cover" />}
            {page.hero_image_url && <div className="absolute inset-0 bg-black/65" />}
            <div className="relative z-10 max-w-3xl"><h1 className="mb-4 text-3xl font-bold md:text-4xl">{page.hero_title}</h1><p className="whitespace-pre-line text-sm leading-8 text-white/85 md:text-base">{page.intro}</p></div>
          </section>

          <section className="mb-10">
            <h2 className="mb-6 text-center text-xl font-bold">{page.why_title}</h2>
            <div className="grid gap-6 md:grid-cols-3">{[
              { title: page.mission_title, text: page.mission_text, icon: Target },
              { title: page.vision_title, text: page.vision_text, icon: Eye },
              { title: page.values_title, text: page.values_text, icon: Heart },
            ].filter((item) => item.text).map(({ title, text, icon: Icon }) => <Card key={title} className="p-6 text-center"><Icon className="mx-auto mb-4 size-7 text-gold-dark" /><h3 className="mb-2 font-bold">{title}</h3><p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">{text}</p></Card>)}</div>
          </section>

          {page.show_statistics && page.statistics.length > 0 && <section aria-label="آمار آزادگذر" className="mb-10 grid grid-cols-2 gap-4 md:grid-cols-4">{page.statistics.map((stat) => {
            const Icon = statisticIcons[stat.icon] || Users;
            return <Card key={stat.id} className="p-5 text-center"><Icon className="mx-auto mb-3 size-7 text-gold-dark" /><p className="text-2xl font-bold text-brand">{toPersianNumber(stat.value.toLocaleString('en-US'))}{stat.suffix}</p><p className="mt-1 text-xs text-muted-foreground">{stat.label}</p></Card>;
          })}</section>}

          {page.show_team && page.team_members.length > 0 && <section className="mb-10"><h2 className="mb-6 text-center text-xl font-bold">{page.team_title}</h2><div className="grid grid-cols-2 gap-4 md:grid-cols-4">{page.team_members.map((member) => <Card key={member.id} className="overflow-hidden p-0">
            <div className="relative flex aspect-[4/3] items-center justify-center bg-secondary">{member.photo_url ? <OptimizedImage src={resolveMediaUrl(member.photo_url)} alt={member.name} fill sizes="(max-width: 768px) 50vw, 25vw" className="object-cover" /> : <Users className="size-12 text-gold-dark/50" />}</div>
            <div className="p-4 text-center"><h3 className="text-sm font-bold">{member.name}</h3><p className="mt-1 text-xs text-muted-foreground">{member.role}</p>{member.description && <p className="mt-3 whitespace-pre-line text-xs leading-6 text-muted-foreground">{member.description}</p>}</div>
          </Card>)}</div></section>}

          {page.show_trust_items && page.trust_items.length > 0 && <section><h2 className="mb-6 text-center text-xl font-bold">{page.trust_title}</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{page.trust_items.map((item) => {
            const Icon = trustIcons[item.icon] || ShieldCheck;
            return <Card key={item.id} className="flex flex-row items-start gap-3 p-5"><Icon className="size-5 shrink-0 text-gold-dark" /><div><h3 className="text-sm font-semibold">{item.title}</h3><p className="mt-2 text-xs leading-6 text-muted-foreground">{item.description}</p></div></Card>;
          })}</div></section>}
        </>}
      </div>
    </div>
  );
}
