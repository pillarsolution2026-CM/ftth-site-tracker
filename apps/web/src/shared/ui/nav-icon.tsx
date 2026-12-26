/**
 * Line icons for the menus (24px grid, stroke 2, currentColor). They are decoration only: the
 * label next to them carries the meaning, so each is `aria-hidden`.
 */
const PATHS = {
  workOrders: 'M9 4h6l1 2h3v15H5V6h3zM9 4v3h6V4M8.5 12h7M8.5 16h5',
  cadFiles: 'M4 20 12 4l8 16zM8.5 14h7M12 4v16',
  designRevisions: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  contract: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4',
  contractors:
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  record: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 12m-5 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0',
  updates: 'M4 6h16M4 12h16M4 18h10M18 16l2 2 3-4',
  crossConnection: 'M6 4v6a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v2M18 4v6a4 4 0 0 1-4 4h-4a4 4 0 0 0-4 4v2',
  asbuilt: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM9.5 9.5l2 2 3.5-3.5',
  supervisorSites: 'M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21v-1a6 6 0 0 1 12 0v1M4 9h2M18 9h2',
  home: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  projects: 'M3 7h7l2 2h9v11H3zM3 7V5h6',
  elementGroups: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 16.5h7M16.5 13v7',
  materials: 'M3 8l9-5 9 5-9 5zM3 8v8l9 5 9-5V8M12 13v8',
  users: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a8 8 0 0 1 16 0v1',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  menu: 'M4 6h16M4 12h16M4 18h16',
} as const;

export type NavIconName = keyof typeof PATHS;

export function isNavIconName(name: string): name is NavIconName {
  return name in PATHS;
}

export function NavIcon({ name, className = '' }: { name: NavIconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
