import type { Metadata } from 'next';
import { LookView } from '@/components/LookView';

export const metadata: Metadata = { title: 'Your look' };

export default async function LookPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
      <LookView lookKey={decodeURIComponent(key)} />
    </div>
  );
}
