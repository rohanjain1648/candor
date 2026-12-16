'use client';

import { useEffect } from 'react';
import { getRoom } from '@/client/fitting-room';

/** Restores the photo and looks saved on this device, and resumes renders a reload cut off. */
export function RoomLoader() {
  useEffect(() => {
    void getRoom().load();
  }, []);
  return null;
}
