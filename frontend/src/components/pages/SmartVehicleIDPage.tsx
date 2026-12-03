'use client';

import { useRef, useState } from 'react';
import { SmartVehicleHero } from '@/components/smart-vehicle/SmartVehicleHero';
import { PrivateGarage } from '@/components/smart-vehicle/PrivateGarage';
import { useNavigation } from '@/stores/navigation';

export function SmartVehicleIDPage() {
  const intent = useNavigation(state => state.pageData?.intent);
  const [trigger, setTrigger] = useState(0);
  const garage = useRef<HTMLElement>(null);
  function showGarage() { garage.current?.scrollIntoView({ block: 'start', behavior: 'auto' }); }
  return <div className="min-h-screen" dir="rtl">
    <SmartVehicleHero onAdd={() => { setTrigger(value => value + 1); showGarage(); }} onShowGarage={showGarage} />
    <section ref={garage} className="scroll-mt-24 bg-[#faf8f5] py-8 sm:py-10 lg:py-16">
      <div className="mx-auto w-full max-w-[84rem] px-4 sm:px-6 lg:px-10">
        <PrivateGarage addIntent={intent === 'add'} trigger={trigger} />
      </div>
    </section>
  </div>;
}
