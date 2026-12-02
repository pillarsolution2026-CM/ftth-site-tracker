/**
 * Line icons (24 × 24, 2 px strokes, currentColor) for navigation and headers. Decorative:
 * always next to a word, so they are hidden from assistive tech.
 */
export type IconName =
  | 'home'
  | 'folder'
  | 'map'
  | 'layers'
  | 'file'
  | 'clipboard'
  | 'users'
  | 'user'
  | 'pencil'
  | 'route'
  | 'link'
  | 'pin'
  | 'list'
  | 'logout'
  | 'settings'
  | 'grid'
  | 'box'
  | 'globe'
  | 'chevron';

const PATHS: Record<IconName, string[]> = {
  home: ['M3 11l9-7 9 7', 'M5 10v10h14V10'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z'],
  map: ['M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4L15 6.5 9 4z', 'M9 4v13.5', 'M15 6.5V20'],
  layers: ['M12 3l9 5-9 5-9-5 9-5z', 'M3 13l9 5 9-5'],
  file: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z', 'M14 3v5h5'],
  clipboard: [
    'M9 4h6v3H9z',
    'M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3',
    'M9 12h6',
    'M9 16h4',
  ],
  users: [
    'M16 20a4 4 0 0 0-8 0',
    'M12 13a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    'M21 19a3.5 3.5 0 0 0-4-3.4',
    'M3 19a3.5 3.5 0 0 1 4-3.4',
  ],
  user: ['M4 20a8 8 0 0 1 16 0', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  pencil: ['M4 20h4L19 9l-4-4L4 16v4z', 'M13.5 6.5l4 4'],
  route: [
    'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6',
  ],
  link: [
    'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1',
    'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  ],
  pin: [
    'M12 21s7-6.1 7-11.5a7 7 0 0 0-14 0C5 14.9 12 21 12 21z',
    'M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  ],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  logout: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 8l-4 4 4 4', 'M6 12h10'],
  settings: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M19 12h2',
    'M3 12h2',
    'M12 3v2',
    'M12 19v2',
    'M17 7l1.4-1.4',
    'M5.6 18.4L7 17',
    'M17 17l1.4 1.4',
    'M5.6 5.6L7 7',
  ],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  box: ['M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
  globe: [
    'M3 12h18',
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    'M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  ],
  chevron: ['M9 6l6 6-6 6'],
};

export function Icon({
  name,
  size = 20,
  className = '',
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
