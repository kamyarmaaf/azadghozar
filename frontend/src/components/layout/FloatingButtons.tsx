import { ChatWindow } from '@/components/layout/ChatWindow';

export function FloatingButtons({ aboveMobileNavigation }: { aboveMobileNavigation?: boolean }) {
  return <ChatWindow aboveMobileNavigation={aboveMobileNavigation} />;
}
