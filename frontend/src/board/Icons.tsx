const PATHS: Record<string, React.ReactNode> = {
  select: <path d="M5 3l13 7-6 2-2 6z" />,
  sticky: <path d="M4 4h16v10l-6 6H4zM14 20v-6h6" />,
  rect: <rect x="3.5" y="6" width="17" height="12" rx="2.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="9" ry="6.5" />,
  text: <path d="M5 6h14M12 6v13M9 19h6" />,
  frame: <rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3.5 3" />,
  connector: <path d="M5 19L19 5M10 5h9v9" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" />,
  share: <path d="M4 12v7h16v-7M12 16V3M7.5 7.5L12 3l4.5 4.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  back: <path d="M15 5l-7 7 7 7" />,
  logout: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  board: <path d="M4 5h16v14H4zM4 10h16M10 10v9" />,
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c6bff" />
          <stop offset="1" stopColor="#ff6b9a" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#lg)" />
      <path d="M8 22V10l8 8 8-8v12" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
