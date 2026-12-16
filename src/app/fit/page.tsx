import type { Metadata } from 'next';
import { FitFlow } from '@/components/FitFlow';

export const metadata: Metadata = { title: 'Your photo' };

export default async function FitPage({ searchParams }: { searchParams: Promise<{ with?: string }> }) {
  const { with: start } = await searchParams;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
      <FitFlow start={start === 'model' ? 'models' : start === 'upload' ? 'upload' : 'choose'} />
    </div>
  );
}
