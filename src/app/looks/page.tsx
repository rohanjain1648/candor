import type { Metadata } from 'next';
import { LooksBoard } from '@/components/LooksBoard';

export const metadata: Metadata = { title: 'Fitting room' };

export default function LooksPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
      <LooksBoard />
    </div>
  );
}
