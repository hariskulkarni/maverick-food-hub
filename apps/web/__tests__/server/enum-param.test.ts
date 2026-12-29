import { it, expect } from 'vitest';
import { SosStatus } from '@prisma/client';
import { enumParam } from '@/server/http/validate';

it('passes only real enum values to a query', () => {
  expect(enumParam(SosStatus, 'ACTIVE')).toBe('ACTIVE');
  for (const bad of ["ACTIVE' OR 1=1", 'active', '', null, 'constructor', '__proto__']) expect(enumParam(SosStatus, bad)).toBeUndefined();
});
