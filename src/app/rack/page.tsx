import type { Metadata } from 'next';
import { Rack } from '@/components/Rack';

export const metadata: Metadata = { title: 'The rack' };

export default function RackPage() {
  return <Rack />;
}
