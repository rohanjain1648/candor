import type { Metadata } from 'next';
import { EngineRoom } from '@/components/EngineRoom';

export const metadata: Metadata = { title: 'Engine room' };

export default function EnginePage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
      <EngineRoom />
    </div>
  );
}
