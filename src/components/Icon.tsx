/** Unified @aricons/react animated morphing icon vocabulary + Spine/Stamp brand mark.
 *  All 55 app icons (built-in Aricons + custom SGOU domain glyphs) render through <Aricon>
 *  for uniform rounded stroke geometry and spring-based path morphing. */
import {
  Aricon,
  iconArrowLeft,
  iconArrowRight,
  iconBadgeCheck,
  iconBolt,
  iconBookmark,
  iconCheck,
  iconChevronRight,
  iconClose,
  iconCopy,
  iconDownload,
  iconEdit,
  iconExpand,
  iconFilter,
  iconGrid,
  iconHeart,
  iconHome,
  iconLayers,
  iconList,
  iconMinus,
  iconMoreVertical,
  iconPalette,
  iconPlus,
  iconRefresh,
  iconRotateLeft,
  iconRotateRight,
  iconSearch,
  iconShare,
  iconSparkle,
  iconSparkles,
  iconStar,
  iconSwap,
  iconTrash,
  iconUndo,
  iconWand,
  type Icon as AriconPaths,
  type MorphOptions
} from '@aricons/react';

export type IconName =
  | 'home' | 'grid' | 'mark' | 'user' | 'search' | 'book' | 'paper'
  | 'back' | 'chev' | 'x' | 'dl' | 'save' | 'ok' | 'dots' | 'tune'
  | 'copy' | 'flag' | 'warn' | 'star' | 'moon' | 'info' | 'heart'
  | 'sync' | 'swap' | 'spark' | 'aa' | 'palette' | 'plus' | 'minus'
  | 'full' | 'link' | 'quote' | 'web' | 'trash' | 'kbd' | 'org'
  | 'chart' | 'phone' | 'share' | 'list' | 'camera' | 'image'
  | 'rotate-cw' | 'rotate-ccw' | 'bolt' | 'undo' | 'folder' | 'edit'
  | 'pin' | 'play' | 'studio' | 'clock' | 'layers' | 'check-badge' | 'arrow' | 'sun';

// Custom SGOU domain glyphs authored on the exact same 24x24 rounded line grid
// so they morph seamlessly alongside @aricons/react built-ins.
const cHomeHover: AriconPaths = [
  'M2.8 10.6L12 2.8l9.2 7.8',
  'M5.2 9.4V19.6a1.4 1.4 0 0 0 1.4 1.4h10.8a1.4 1.4 0 0 0 1.4-1.4V9.4',
  'M9.8 21v-5.2a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2V21'
];
const cGridHover: AriconPaths = [
  'M3 4.2a1.8 1.8 0 0 1 1.8-1.8h4.4A1.8 1.8 0 0 1 11 4.2v4.4a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 8.6z',
  'M13 4.2a1.8 1.8 0 0 1 1.8-1.8h4.4A1.8 1.8 0 0 1 21 4.2v4.4a1.8 1.8 0 0 1-1.8 1.8h-4.4A1.8 1.8 0 0 1 13 8.6z',
  'M3 15.4a1.8 1.8 0 0 1 1.8-1.8h4.4a1.8 1.8 0 0 1 1.8 1.8v4.4a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 19.8z',
  'M13 15.4a1.8 1.8 0 0 1 1.8-1.8h4.4a1.8 1.8 0 0 1 1.8 1.8v4.4a1.8 1.8 0 0 1-1.8 1.8h-4.4a1.8 1.8 0 0 1-1.8-1.8z'
];
const cUser: AriconPaths = [
  'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  'M4.5 20.5c1-3.7 3.8-5.8 7.5-5.8s6.5 2.1 7.5 5.8'
];
const cUserHover: AriconPaths = [
  'M12 11.4a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4z',
  'M3.8 20.8c1.2-4.2 4.2-6.4 8.2-6.4s7 2.2 8.2 6.4'
];
const cFolder: AriconPaths = [
  'M3.5 7.5a2 2 0 0 1 2-2h3.6l1.8 2h7.6a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'
];
const cFolderHover: AriconPaths = [
  'M3.5 9.2V6.8a2 2 0 0 1 2-2h3.4l1.9 2.2h7.2a2 2 0 0 1 2 2v1.2',
  'M2.6 10.6h18.8l-1.4 7.7a2 2 0 0 1-2 1.7H6a2 2 0 0 1-2-1.7z'
];
const cSearchHover: AriconPaths = [
  'M10.8 18.2a7.4 7.4 0 1 0 0-14.8 7.4 7.4 0 0 0 0 14.8z',
  'M21.2 21.2l-5-5'
];
const cBook: AriconPaths = [
  'M4.5 18.5V5.5a2.5 2.5 0 0 1 2.5-2.5h12.5v15H7a2.5 2.5 0 0 0-2.5 2.5',
  'M4.5 18.5A2.5 2.5 0 0 0 7 21h12.5',
  'M9 7.8h6.5M9 11.4h4.2'
];
const cBookHover: AriconPaths = [
  'M4.5 18.2V4.8a2.2 2.2 0 0 1 2.2-2.2h12.8v14.8H6.7a2.2 2.2 0 0 0-2.2 2.2',
  'M4.5 19.2A2.2 2.2 0 0 0 6.7 21.4h12.8',
  'M9 6.9h7M9 10.8h5.4'
];
const cPaper: AriconPaths = [
  'M7 3h7.2l4.3 4.3V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  'M14 3v4.5h4.5',
  'M9 12.2h6M9 16h4.2'
];
const cPaperHover: AriconPaths = [
  'M6.5 2.8h7.4l4.6 4.6V19a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2V4.8a2 2 0 0 1 2-2z',
  'M13.6 2.8v4.8h4.8',
  'M8.5 11.6h7M8.5 15.6h5.5'
];
const cStudio: AriconPaths = [
  'M3.5 7.2V5.3a1.8 1.8 0 0 1 1.8-1.8h1.9',
  'M16.8 3.5h1.9a1.8 1.8 0 0 1 1.8 1.8v1.9',
  'M20.5 16.8v1.9a1.8 1.8 0 0 1-1.8 1.8h-1.9',
  'M7.2 20.5H5.3a1.8 1.8 0 0 1-1.8-1.8v-1.9',
  'M8 6.8h8a1.6 1.6 0 0 1 1.6 1.6v7.2a1.6 1.6 0 0 1-1.6 1.6H8a1.6 1.6 0 0 1-1.6-1.6V8.4A1.6 1.6 0 0 1 8 6.8z',
  'M9.5 10.6h5M9.5 13.6h3.2'
];
const cStudioHover: AriconPaths = [
  'M2.8 7.5V4.8a2 2 0 0 1 2-2h2.7',
  'M16.5 2.8h2.7a2 2 0 0 1 2 2v2.7',
  'M21.2 16.5v2.7a2 2 0 0 1-2 2h-2.7',
  'M7.5 21.2H4.8a2 2 0 0 1-2-2v-2.7',
  'M8.5 7.5h7a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15V9a1.5 1.5 0 0 1 1.5-1.5z',
  'M12 9.4l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z'
];
const cSave: AriconPaths = [
  'M18.5 20.5h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h10l5 5v10a2 2 0 0 1-2 2z',
  'M16.5 20.5v-7h-9v7M7.5 3.5v4.5h7'
];
const cFlag: AriconPaths = [
  'M5.5 21V4',
  'M5.5 4h11.2l-2.1 4 2.1 4H5.5'
];
const cWarn: AriconPaths = [
  'M12 3.5l9.5 17h-19z',
  'M12 10v4.8M12 17.5h.01'
];
const cMoon: AriconPaths = [
  'M20.2 14.3A8.2 8.2 0 0 1 9.7 3.8a8.2 8.2 0 1 0 10.5 10.5z'
];
const cSun: AriconPaths = [
  'M12 15.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z',
  'M12 3.5v1.6M12 18.9v1.6M6 6l1.1 1.1M16.9 16.9L18 18M3.5 12h1.6M18.9 12h1.6M6 18l1.1-1.1M16.9 7.1L18 6'
];
const cInfo: AriconPaths = [
  'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  'M12 11.2v5.3M12 7.8h.01'
];
const cAa: AriconPaths = [
  'M3.2 18l4.8-12 4.8 12M5 14h6',
  'M14.8 18l3.2-7.8 3.2 7.8M16 15.4h4'
];
const cLink: AriconPaths = [
  'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1',
  'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'
];
const cQuote: AriconPaths = [
  'M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v7c0 2.4-1.5 3.9-4 4.4',
  'M19 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v7c0 2.4-1.5 3.9-4 4.4'
];
const cWeb: AriconPaths = [
  'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  'M3.2 12h17.6',
  'M12 3c2.8 3 2.8 15 0 18',
  'M12 3c-2.8 3-2.8 15 0 18'
];
const cKbd: AriconPaths = [
  'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  'M6.5 10h.01M10.2 10h.01M13.8 10h.01M17.5 10h.01M7.5 14h9'
];
const cOrg: AriconPaths = [
  'M3 20.5h18',
  'M5.5 20.5V8.5l6.5-4 6.5 4v12',
  'M9.5 20.5v-5h5v5'
];
const cChart: AriconPaths = [
  'M4 20V4M4 20h16',
  'M8.5 16v-5M12.5 16V8M16.5 16v-3.2'
];
const cPhone: AriconPaths = [
  'M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z',
  'M11 18h2'
];
const cCamera: AriconPaths = [
  'M4 8.2h3l1.8-2.7h6.4L17 8.2h3a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7.8a2 2 0 0 1 2-2z',
  'M12 17a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z'
];
const cImage: AriconPaths = [
  'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  'M8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  'M20.8 15.5l-5-4.8L5.2 19.8'
];
const cPin: AriconPaths = [
  'M12 17v4.5',
  'M8.2 3.5h7.6l-1 5.6 2.8 3.9H6.4l2.8-3.9z'
];
const cPlay: AriconPaths = [
  'M7.5 5.2l11.2 6.8L7.5 18.8z'
];
const cClock: AriconPaths = [
  'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  'M12 7v5l3.3 2'
];

const ICON_MAP: Record<IconName, AriconPaths> = {
  home: iconHome,
  grid: iconGrid,
  mark: iconBookmark,
  user: cUser,
  search: iconSearch,
  book: cBook,
  paper: cPaper,
  back: iconArrowLeft,
  chev: iconChevronRight,
  x: iconClose,
  dl: iconDownload,
  save: cSave,
  ok: iconCheck,
  dots: iconMoreVertical,
  tune: iconFilter,
  copy: iconCopy,
  flag: cFlag,
  warn: cWarn,
  star: iconStar,
  moon: cMoon,
  info: cInfo,
  heart: iconHeart,
  sync: iconRefresh,
  swap: iconSwap,
  spark: iconSparkles,
  aa: cAa,
  palette: iconPalette,
  plus: iconPlus,
  minus: iconMinus,
  full: iconExpand,
  link: cLink,
  quote: cQuote,
  web: cWeb,
  trash: iconTrash,
  kbd: cKbd,
  org: cOrg,
  chart: cChart,
  phone: cPhone,
  share: iconShare,
  list: iconList,
  camera: cCamera,
  image: cImage,
  'rotate-cw': iconRotateRight,
  'rotate-ccw': iconRotateLeft,
  bolt: iconBolt,
  undo: iconUndo,
  folder: cFolder,
  edit: iconEdit,
  pin: cPin,
  play: cPlay,
  studio: cStudio,
  clock: cClock,
  layers: iconLayers,
  'check-badge': iconBadgeCheck,
  arrow: iconArrowRight,
  sun: cSun
};

const SOLID_FILL_SET = new Set<IconName>(['star', 'heart', 'mark', 'pin', 'play', 'bolt']);
const FILLED_SET = new Set<IconName>([
  'home', 'grid', 'mark', 'user', 'book', 'paper', 'star', 'heart',
  'folder', 'pin', 'play', 'studio', 'bolt', 'clock', 'layers', 'search', 'dl'
]);

const DEFAULT_MORPHS: Partial<Record<IconName, MorphOptions>> = {
  // Primary Navigation & Core Surfaces
  home: { states: { hover: cHomeHover, press: cHomeHover }, duration: 220, easing: 'spring' },
  grid: { states: { hover: cGridHover, press: cGridHover }, duration: 220, easing: 'spring' },
  folder: { states: { hover: cFolderHover, press: cFolderHover }, duration: 240, easing: 'spring' },
  user: { states: { hover: cUserHover, press: cUserHover }, duration: 220, easing: 'spring' },
  search: { states: { hover: cSearchHover, press: cSearchHover }, duration: 220, easing: 'spring' },
  book: { states: { hover: cBookHover, press: cBookHover }, duration: 240, easing: 'spring' },
  paper: { states: { hover: cPaperHover, press: cPaperHover }, duration: 240, easing: 'spring' },
  studio: { states: { hover: cStudioHover, press: iconSparkle }, duration: 260, easing: 'spring' },
  // Action & Feedback Morphs
  chev: { states: { hover: iconArrowRight }, duration: 220, easing: 'spring' },
  ok: { states: { hover: iconBadgeCheck }, duration: 220, easing: 'spring' },
  dl: { states: { press: { icon: iconCheck, revertAfter: 1000 } }, duration: 260, easing: 'spring' },
  copy: { states: { press: { icon: iconCheck, revertAfter: 1100 } }, duration: 260, easing: 'spring' },
  save: { states: { press: { icon: iconCheck, revertAfter: 1000 } }, duration: 260, easing: 'spring' },
  spark: { states: { hover: iconWand, press: iconSparkle }, duration: 260, easing: 'spring' },
  sync: { states: { press: { icon: iconRefresh, type: 'spin', revertAfter: 650 } }, duration: 520, easing: 'ease-out' },
  'rotate-cw': { states: { press: { icon: iconRotateRight, type: 'spin', revertAfter: 460 } }, duration: 420, easing: 'spring' },
  'rotate-ccw': { states: { press: { icon: iconRotateLeft, type: 'spin', revertAfter: 460 } }, duration: 420, easing: 'spring' },
  swap: { states: { press: { icon: iconRefresh, type: 'spin', revertAfter: 420 } }, duration: 360, easing: 'spring' },
  star: { states: { press: iconSparkle }, duration: 240, easing: 'spring' },
  bolt: { states: { hover: iconSparkle }, duration: 220, easing: 'spring' },
  layers: { states: { hover: iconGrid }, duration: 260, easing: 'spring' }
};

export function IconSprite() {
  // No hidden SVG sprite needed — @aricons/react renders inline tree-shaken SVGs with morph engine.
  return null;
}

export function Icon({
  name,
  size,
  filled,
  morphTo,
  morphState
}: {
  name: IconName;
  size?: 'xs' | 'sm' | 'lg';
  filled?: boolean;
  morphTo?: IconName;
  morphState?: string | null;
}) {
  const useFilled = Boolean(filled && FILLED_SET.has(name));
  const useSolid = Boolean(filled && SOLID_FILL_SET.has(name));
  const cls = [
    'ic',
    `ic-${name}`,
    size || '',
    useFilled ? 'filled' : '',
    useSolid ? 'solid-fill' : ''
  ].filter(Boolean).join(' ');
  const px = size === 'xs' ? 16 : size === 'sm' ? 20 : size === 'lg' ? 27 : 22;

  const morph: MorphOptions | undefined = morphTo
    ? {
        state: morphState ?? null,
        states: { active: ICON_MAP[morphTo] },
        duration: 280,
        easing: 'spring'
      }
    : DEFAULT_MORPHS[name];

  return (
    <Aricon
      icon={ICON_MAP[name]}
      className={cls}
      size={px}
      strokeWidth={useFilled ? 2.15 : 1.85}
      morph={morph}
    />
  );
}

/** Spine & Exam Stamp monogram — deep Malabar spruce spine, archival ivory SG serif, antique brass bookmark notch. */
export function BrandMarkSvg() {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" fill="#134438" />
      <rect x="4" y="5" width="3" height="26" rx="1.5" fill="#71B8A4" />
      <path d="M26 0h5v9l-2.5-2-2.5 2z" fill="#E9BD68" />
      <text
        x="20"
        y="19"
        text-anchor="middle"
        dominant-baseline="central"
        font-family="Georgia, 'Times New Roman', serif"
        font-size="14.5"
        font-weight="700"
        fill="#F8F6EF"
        letter-spacing="-0.5"
      >
        SG
      </text>
      <rect x="11" y="28.5" width="18" height="1.8" rx="0.9" fill="#E9BD68" opacity="0.92" />
    </svg>
  );
}
