import type { Metadata } from 'next';
import { Lab } from '@/components/Lab';

export const metadata: Metadata = { title: 'Measurement bench' };

export default function LabPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
      <Lab />
    </div>
  );
}
