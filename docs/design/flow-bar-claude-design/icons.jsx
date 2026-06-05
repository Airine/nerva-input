// Best Input — tiny inline-SVG icons (simple shapes; no SF Symbol private-use glyphs)

function Svg({ s = 16, children, sw = 1.5, fill = "none" }) {
  return (
    <svg width={s} height={s} viewBox="0 0 16 16" fill={fill} stroke="currentColor"
         strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const IconSearch = () => <Svg><circle cx="6.6" cy="6.6" r="4.2" /><line x1="9.7" y1="9.7" x2="13.5" y2="13.5" /></Svg>;
const IconGeneral = () => <Svg><line x1="2.5" y1="5" x2="13.5" y2="5" /><line x1="2.5" y1="11" x2="13.5" y2="11" /><circle cx="6" cy="5" r="1.7" fill="var(--win-bg)" /><circle cx="10.5" cy="11" r="1.7" fill="var(--win-bg)" /></Svg>;
const IconEngine = () => <Svg><rect x="4.5" y="4.5" width="7" height="7" rx="1.4" /><line x1="6.5" y1="2.5" x2="6.5" y2="4.5" /><line x1="9.5" y1="2.5" x2="9.5" y2="4.5" /><line x1="6.5" y1="11.5" x2="6.5" y2="13.5" /><line x1="9.5" y1="11.5" x2="9.5" y2="13.5" /><line x1="2.5" y1="6.5" x2="4.5" y2="6.5" /><line x1="2.5" y1="9.5" x2="4.5" y2="9.5" /><line x1="11.5" y1="6.5" x2="13.5" y2="6.5" /><line x1="11.5" y1="9.5" x2="13.5" y2="9.5" /></Svg>;
const IconRewrite = () => <Svg><path d="M8 2.2 L9 6 L13 7 L9 8 L8 11.8 L7 8 L3 7 L7 6 Z" fill="currentColor" stroke="none" /><circle cx="12.4" cy="12" r="1" fill="currentColor" stroke="none" /></Svg>;
const IconAccess = () => <Svg><circle cx="8" cy="8" r="5.6" /><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" /></Svg>;
const IconLock = () => <Svg><rect x="3.5" y="7" width="9" height="6.5" rx="1.6" /><path d="M5.5 7 V5.3 a2.5 2.5 0 0 1 5 0 V7" /></Svg>;

// menubar battery (CSS-drawn would be fine; SVG keeps it crisp)
const IconBattery = () => (
  <svg width="24" height="13" viewBox="0 0 24 13" aria-hidden="true">
    <rect x="0.6" y="0.6" width="20" height="11.8" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.5" />
    <rect x="2.2" y="2.2" width="14" height="8.6" rx="1.6" fill="currentColor" />
    <rect x="21.4" y="4" width="1.8" height="5" rx="0.9" fill="currentColor" fillOpacity="0.5" />
  </svg>
);
const IconWifi = () => (
  <svg width="18" height="13" viewBox="0 0 18 13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
    <path d="M2 5.2 A10 10 0 0 1 16 5.2" opacity="0.85" />
    <path d="M4.5 7.6 A6.2 6.2 0 0 1 13.5 7.6" opacity="0.85" />
    <circle cx="9" cy="10.4" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);

// dock app marks (decorative, simple)
const DockFinder = () => <Svg s="22" sw="1.6"><path d="M8 2.5 a5.5 5.5 0 1 0 0 11 a5.5 5.5 0 1 0 0 -11Z" fill="none" /><path d="M8 2.5 a5.5 5.5 0 0 1 0 11 Z" fill="currentColor" stroke="none" opacity="0.5"/><circle cx="5.6" cy="6.5" r="0.9" fill="currentColor" stroke="none"/><circle cx="10.4" cy="6.5" r="0.9" fill="currentColor" stroke="none"/></Svg>;
const DockChat = () => <Svg s="22" sw="1.6"><path d="M3 5.5 a2 2 0 0 1 2 -2 h6 a2 2 0 0 1 2 2 v3 a2 2 0 0 1 -2 2 H7 l-2.5 2 v-2 H5 a2 2 0 0 1 -2 -2Z" fill="currentColor" stroke="none"/></Svg>;
const DockNotes = () => <Svg s="22" sw="1.6"><line x1="4.5" y1="5" x2="11.5" y2="5"/><line x1="4.5" y1="8" x2="11.5" y2="8"/><line x1="4.5" y1="11" x2="9" y2="11"/></Svg>;
const DockCode = () => <Svg s="22" sw="1.6"><path d="M6 5 L3 8 L6 11"/><path d="M10 5 L13 8 L10 11"/></Svg>;
const DockBrowser = () => <Svg s="22" sw="1.6"><circle cx="8" cy="8" r="5.5"/><line x1="2.5" y1="8" x2="13.5" y2="8"/><path d="M8 2.5 a8 8 0 0 1 0 11 a8 8 0 0 1 0 -11"/></Svg>;

Object.assign(window, {
  IconSearch, IconGeneral, IconEngine, IconRewrite, IconAccess, IconLock,
  IconBattery, IconWifi, DockFinder, DockChat, DockNotes, DockCode, DockBrowser,
});
