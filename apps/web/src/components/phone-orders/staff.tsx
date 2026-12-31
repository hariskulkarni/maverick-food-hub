'use client';
import { createContext, useContext } from 'react';
import type { Call } from './api';

/** For which restaurant the staff screens work. `place` is set for admin assistants, who work for many. */
export interface StaffScreen { call: Call; place: string | null }

const Staff = createContext<StaffScreen | null>(null);
export const StaffProvider = Staff.Provider;

export function useStaff(): StaffScreen {
  const staff = useContext(Staff);
  if (!staff) throw new Error('Phone order screens need a StaffProvider');
  return staff;
}
