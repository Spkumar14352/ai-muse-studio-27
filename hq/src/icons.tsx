// Small stroke icons (24-grid, currentColor). Decorative: every use sits beside a text label or an aria-label.
const PATHS = {
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  store: "M4 9l1.2-5h13.6L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M9.5 20v-5h5v5",
  portfolio: "M12 3a9 9 0 1 0 9 9h-9V3zM16 3.6A9 9 0 0 1 20.4 8H16V3.6z",
  marketing: "M4 10v4l3 .5L9 20h2.500l-1.200-5L19 18V6l-12 4H4z",
  reports: "M6 3h8l4 4v14H6V3zM14 3v4h4M9 12h6M9 16h6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.500 4.500",
  refresh: "M20 11A8 8 0 0 0 5.500 7M4 4v4h4M4 13a8 8 0 0 0 14.500 4M20 20v-4h-4",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400",
  moon: "M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z",
  signout: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  arrow: "M9 6l6 6-6 6",
  check: "M5 12.500l4.500 4.500L19 7.500",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
  );
}
