'use client';
/** Day / night switch for a map. The choice is remembered and shared by every map on this device. */
import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { storeMapStyle, storedMapStyle, type MapStyleId } from './basemap';

export function StyleToggle({ onChange, className = 'absolute bottom-10 left-3 z-[400]' }: {
  onChange: (id: MapStyleId) => void;
  className?: string;
}) {
  const [style, setStyle] = useState<MapStyleId>(storedMapStyle);
  const night = style === 'night';
  return (
    <button
      type="button"
      aria-pressed={night}
      onClick={() => {
        const next = night ? 'day' : 'night';
        setStyle(next);
        storeMapStyle(next);
        onChange(next);
      }}
      className={`${className} inline-flex h-11 items-center gap-2 rounded-full bg-white px-3 text-xs font-semibold text-gray-700 shadow-md ring-1 ring-black/5 hover:bg-gray-50`}
    >
      {night ? <Moon aria-hidden className="size-4" /> : <Sun aria-hidden className="size-4" />} Night map
    </button>
  );
}
