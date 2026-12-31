/** Shared 24px-grid SVG icon vocabulary with filled/active variants & Spine/Stamp brand mark. */
export type IconName =
  | 'home' | 'grid' | 'mark' | 'user' | 'search' | 'book' | 'paper'
  | 'back' | 'chev' | 'x' | 'dl' | 'save' | 'ok' | 'dots' | 'tune'
  | 'copy' | 'flag' | 'warn' | 'star' | 'moon' | 'info' | 'heart'
  | 'sync' | 'swap' | 'spark' | 'aa' | 'palette' | 'plus' | 'minus'
  | 'full' | 'link' | 'quote' | 'web' | 'trash' | 'kbd' | 'org'
  | 'chart' | 'phone' | 'share' | 'list' | 'camera' | 'image'
  | 'rotate-cw' | 'rotate-ccw' | 'bolt' | 'undo' | 'folder' | 'edit'
  | 'pin' | 'play' | 'studio' | 'clock' | 'layers' | 'check-badge' | 'arrow' | 'sun';

const FILLED_SET = new Set<IconName>([
  'home', 'grid', 'mark', 'user', 'book', 'paper', 'star', 'heart',
  'folder', 'pin', 'play', 'studio', 'bolt', 'clock', 'layers', 'search', 'dl'
]);

export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {/* Outlined (default) 24px grid icons */}
        <symbol id="i-home" viewBox="0 0 24 24"><path d="M3 10.8L12 3l9 7.8M5.5 9.8V20a1 1 0 0 0 1 1H10v-5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V21h3.5a1 1 0 0 0 1-1V9.8" /></symbol>
        <symbol id="i-grid" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></symbol>
        <symbol id="i-mark" viewBox="0 0 24 24"><path d="M6 3.5a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 18 3.5V21l-6-4-6 4z" /></symbol>
        <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1-3.8 3.8-6 7.5-6s6.5 2.2 7.5 6" /></symbol>
        <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></symbol>
        <symbol id="i-book" viewBox="0 0 24 24"><path d="M4 19V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h13" /></symbol>
        <symbol id="i-paper" viewBox="0 0 24 24"><path d="M7.5 3h8l3.5 3.5V19a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM15 3v4h4M9 12h6M9 16h6" /></symbol>
        <symbol id="i-back" viewBox="0 0 24 24"><path d="M19 12H5M12 5l-7 7 7 7" /></symbol>
        <symbol id="i-chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></symbol>
        <symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></symbol>
        <symbol id="i-dl" viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></symbol>
        <symbol id="i-save" viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><path d="M17 21v-8H7v8M7 3v5h8" /></symbol>
        <symbol id="i-ok" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></symbol>
        <symbol id="i-dots" viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="2.1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none" /><circle cx="12" cy="18.5" r="2.1" fill="currentColor" stroke="none" /></symbol>
        <symbol id="i-tune" viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h5M13 17h7" /><circle cx="15" cy="7" r="2" /><circle cx="11" cy="17" r="2" /></symbol>
        <symbol id="i-copy" viewBox="0 0 24 24"><path d="M9 9h11v11H9zM5 15V5a1 1 0 0 1 1-1h10" /></symbol>
        <symbol id="i-flag" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></symbol>
        <symbol id="i-warn" viewBox="0 0 24 24"><path d="M12 3l10 18H2zM12 10v5M12 18h.01" /></symbol>
        <symbol id="i-star" viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></symbol>
        <symbol id="i-moon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></symbol>
        <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></symbol>
        <symbol id="i-heart" viewBox="0 0 24 24"><path d="M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.3 12 20 12 20z" /></symbol>
        <symbol id="i-sync" viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14-4M4 5v4h4M4 13a8 8 0 0 0 14 4M20 19v-4h-4" /></symbol>
        <symbol id="i-swap" viewBox="0 0 24 24"><path d="M7 7h12l-3-3M17 17H5l3 3" /></symbol>
        <symbol id="i-spark" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></symbol>
        <symbol id="i-aa" viewBox="0 0 24 24"><path d="M3 18l5-12 5 12M5 14h6M15 18l3.5-8 3.5 8M16.3 15.5h4.4" /></symbol>
        <symbol id="i-palette" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 0 0 18V3z" fill="currentColor" stroke="none" /></symbol>
        <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></symbol>
        <symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14" /></symbol>
        <symbol id="i-full" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></symbol>
        <symbol id="i-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></symbol>
        <symbol id="i-quote" viewBox="0 0 24 24"><path d="M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v7c0 2.5-1.5 4-4 4.5M19 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v7c0 2.5-1.5 4-4 4.5" /></symbol>
        <symbol id="i-web" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></symbol>
        <symbol id="i-trash" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></symbol>
        <symbol id="i-kbd" viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></symbol>
        <symbol id="i-org" viewBox="0 0 24 24"><path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-5h6v5M9 11h.01M15 11h.01" /></symbol>
        <symbol id="i-chart" viewBox="0 0 24 24"><path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" /></symbol>
        <symbol id="i-phone" viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></symbol>
        <symbol id="i-share" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></symbol>
        <symbol id="i-list" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" /></symbol>
        <symbol id="i-camera" viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" /><circle cx="12" cy="13.5" r="3.5" /></symbol>
        <symbol id="i-image" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="M21 15l-5-5L5 20" /></symbol>
        <symbol id="i-rotate-cw" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></symbol>
        <symbol id="i-rotate-ccw" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></symbol>
        <symbol id="i-bolt" viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></symbol>
        <symbol id="i-undo" viewBox="0 0 24 24"><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></symbol>
        <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3 7.5a2 2 0 0 1 2-2h3.8l2 2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></symbol>
        <symbol id="i-edit" viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></symbol>
        <symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 17v5M8 3h8l-1 6 3 4H6l3-4z" /></symbol>
        <symbol id="i-play" viewBox="0 0 24 24"><path d="M8 5.5l11 6.5-11 6.5z" /></symbol>
        <symbol id="i-studio" viewBox="0 0 24 24"><path d="M3.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2.5M16.5 3.5H19A1.5 1.5 0 0 1 20.5 5v2M20.5 17v2a1.5 1.5 0 0 1-1.5 1.5h-2.5M7.5 20.5H5A1.5 1.5 0 0 1 3.5 19v-2" /><rect x="7" y="6.5" width="10" height="11" rx="1.8" /><path d="M9.5 10.2h5M9.5 13h3.2" /><path d="M16.2 14.5l.65 1.65 1.65.65-1.65.65-.65 1.65-.65-1.65-1.65-.65 1.65-.65z" fill="currentColor" stroke="none" /></symbol>
        <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></symbol>
        <symbol id="i-layers" viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5" /></symbol>
        <symbol id="i-check-badge" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.3 2.3 4.7-5.1" /></symbol>
        <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></symbol>
        <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" /></symbol>

        {/* Custom SGOU Layered Duotone / Filled 24px Icons */}
        <symbol id="i-home-f" viewBox="0 0 24 24"><path d="M12.66 2.57a1 1 0 0 0-1.32 0L2.7 10.1a1 1 0 0 0 .66 1.75H5v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8h1.64a1 1 0 0 0 .66-1.75l-8.64-7.68z" opacity="0.28" /><path d="M12.66 2.57a1 1 0 0 0-1.32 0L2.7 10.1a1 1 0 0 0 .66 1.75H5v8a2 2 0 0 0 2 2h2.6v-5.2a1.6 1.6 0 0 1 1.6-1.6h1.6a1.6 1.6 0 0 1 1.6 1.6V22H17a2 2 0 0 0 2-2v-8h1.64a1 1 0 0 0 .66-1.75l-8.64-7.68z" /></symbol>
        <symbol id="i-grid-f" viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="2.8" /><rect x="13" y="3" width="8" height="8" rx="2.8" opacity="0.45" /><rect x="3" y="13" width="8" height="8" rx="2.8" opacity="0.45" /><rect x="13" y="13" width="8" height="8" rx="2.8" /></symbol>
        <symbol id="i-mark-f" viewBox="0 0 24 24"><path d="M6.5 2.5h11A1.5 1.5 0 0 1 19 4v17.2a.8.8 0 0 1-1.26.66L12 17.8l-5.74 4.06A.8.8 0 0 1 5 21.2V4a1.5 1.5 0 0 1 1.5-1.5z" /></symbol>
        <symbol id="i-user-f" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4.5" /><path d="M4.2 20.5a1 1 0 0 0 1 1h13.6a1 1 0 0 0 1-1c0-3.8-3.5-6.4-7.8-6.4s-7.8 2.6-7.8 6.4z" opacity="0.52" /><circle cx="12" cy="8" r="2.2" opacity="0.3" fill="#fff" /></symbol>
        <symbol id="i-folder-f" viewBox="0 0 24 24"><path d="M3 6.8A2.3 2.3 0 0 1 5.3 4.5h3.5c.6 0 1.2.25 1.6.7L12 6.8h6.7A2.3 2.3 0 0 1 21 9v1.5H3V6.8z" opacity="0.45" /><path d="M3 9.5h18v8.7a2.3 2.3 0 0 1-2.3 2.3H5.3A2.3 2.3 0 0 1 3 18.2V9.5z" /></symbol>
        {/* SLM Textbook with Spine & Bookmark Notch */}
        <symbol id="i-book-f" viewBox="0 0 24 24"><rect x="3.5" y="2.5" width="17" height="19" rx="3" opacity="0.28" /><path d="M6.2 2.5h11.3A2 2 0 0 1 19.5 4.5v13a1 1 0 0 1-1 1H6.8a1.5 1.5 0 0 0 0 3H19a.9.9 0 0 1 0 1.8H6.5a3 3 0 0 1-3-3V5.5a3 3 0 0 1 2.7-3z" fill-rule="evenodd" /><path d="M13.5 2.5h3.2v6.2l-1.6-1.2-1.6 1.2V2.5z" opacity="0.95" fill="#fff" /><rect x="8.2" y="10.2" width="6.5" height="1.6" rx="0.8" fill="#fff" opacity="0.88" /><rect x="8.2" y="13.4" width="4.5" height="1.6" rx="0.8" fill="#fff" opacity="0.6" /></symbol>
        {/* Question Paper with Dog-Ear Fold & Answer Lines */}
        <symbol id="i-paper-f" viewBox="0 0 24 24"><path d="M6.8 2.5h7.4l5.3 5.3v11.7a2 2 0 0 1-2 2H6.8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z" opacity="0.32" /><path d="M14.2 2.5v3.8a1.5 1.5 0 0 0 1.5 1.5h3.8L14.2 2.5z" /><path d="M7.2 2.5h6.2v4.1a2 2 0 0 0 2 2h4.1v10.9a2 2 0 0 1-2 2H7.2a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM8.4 11.4a.85.85 0 0 0 0 1.7h7.2a.85.85 0 0 0 0-1.7H8.4zm0 3.6a.85.85 0 0 0 0 1.7h4.6a.85.85 0 0 0 0-1.7H8.4zm0-7a.85.85 0 0 0 0 1.6h3.2a.85.85 0 0 0 0-1.6H8.4z" fill-rule="evenodd" /></symbol>
        {/* Distinctive Assignment Studio Scanner + A4 Sheet + Sparkle Emblem */}
        <symbol id="i-studio-f" viewBox="0 0 24 24"><path d="M4.2 8.2a1 1 0 0 1-1-1V5A2.2 2.2 0 0 1 5.4 2.8h2.2a1 1 0 1 1 0 2H5.4a.2.2 0 0 0-.2.2v2.2a1 1 0 0 1-1 1zm15.6 0a1 1 0 0 1-1-1V5a.2.2 0 0 0-.2-.2h-2.2a1 1 0 1 1 0-2h2.2A2.2 2.2 0 0 1 20.8 5v2.2a1 1 0 0 1-1 1zM7.6 21.2H5.4A2.2 2.2 0 0 1 3.2 19v-2.2a1 1 0 1 1 2 0V19c0 .11.09.2.2.2h2.2a1 1 0 1 1 0 2zm11 0h-2.2a1 1 0 1 1 0-2h2.2c.11 0 .2-.09.2-.2v-2.2a1 1 0 1 1 2 0V19a2.2 2.2 0 0 1-2.2 2.2z" opacity="0.52" /><rect x="6.5" y="5.8" width="11" height="12.4" rx="2.2" /><rect x="8.8" y="8.8" width="6.4" height="1.6" rx="0.8" fill="#fff" opacity="0.92" /><rect x="8.8" y="11.8" width="4.4" height="1.6" rx="0.8" fill="#fff" opacity="0.72" /><path d="M16.6 13.6l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill="#fff" opacity="0.95" /><path d="M17.2 2.2l.65 1.75 1.75.65-1.75.65-.65 1.75-.65-1.75-1.75-.65 1.75-.65z" /></symbol>
        <symbol id="i-star-f" viewBox="0 0 24 24"><path d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z" /></symbol>
        <symbol id="i-heart-f" viewBox="0 0 24 24"><path d="M12 21s-8.4-5.1-8.4-11A4.8 4.8 0 0 1 12 6.4 4.8 4.8 0 0 1 20.4 10c0 5.9-8.4 11-8.4 11z" /></symbol>
        <symbol id="i-pin-f" viewBox="0 0 24 24"><path d="M9 2.5h6a1 1 0 0 1 .98 1.2L15 8.5l2.7 3.6a1 1 0 0 1-.8 1.6H13v7a1 1 0 0 1-2 0v-7H7.1a1 1 0 0 1-.8-1.6L9 8.5l-.98-4.8A1 1 0 0 1 9 2.5z" /></symbol>
        <symbol id="i-play-f" viewBox="0 0 24 24"><path d="M7.5 5.2a1.2 1.2 0 0 1 1.82-1.03l10.6 6.8a1.2 1.2 0 0 1 0 2.06l-10.6 6.8A1.2 1.2 0 0 1 7.5 18.8V5.2z" /></symbol>
        <symbol id="i-bolt-f" viewBox="0 0 24 24"><path d="M13.2 2a.8.8 0 0 1 .64 1.28L11.4 10h6.6a.9.9 0 0 1 .7 1.46l-8.4 10.6a.8.8 0 0 1-1.4-.72L11.1 14H5.2a.9.9 0 0 1-.7-1.46L13.2 2z" /></symbol>
        <symbol id="i-clock-f" viewBox="0 0 24 24"><path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm.9 5.5a.9.9 0 0 0-1.8 0v4.4c0 .3.15.58.4.75l3.2 2.1a.9.9 0 0 0 1-1.5l-2.8-1.85V8z" fill-rule="evenodd" /></symbol>
        <symbol id="i-layers-f" viewBox="0 0 24 24"><path d="M12 2.8l9.2 4.8L12 12.4 2.8 7.6 12 2.8zM3.2 11.9l8.8 4.6 8.8-4.6 1.2 2-10 5.2-10-5.2 1.2-2zm0 4.5l8.8 4.6 8.8-4.6 1.2 2-10 5.2-10-5.2 1.2-2z" opacity="0.92" /></symbol>
        <symbol id="i-search-f" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8" opacity="0.28" /><path d="M10.8 2.8a8 8 0 1 0 4.9 14.3l4.1 4.1a1.2 1.2 0 1 0 1.7-1.7l-4.1-4.1A8 8 0 0 0 10.8 2.8zm0 2.4a5.6 5.6 0 1 1 0 11.2 5.6 5.6 0 0 1 0-11.2z" fill-rule="evenodd" /></symbol>
        <symbol id="i-dl-f" viewBox="0 0 24 24"><rect x="3.5" y="15.5" width="17" height="5.5" rx="2.2" opacity="0.32" /><path d="M12 3a1.2 1.2 0 0 1 1.2 1.2v7.6l2.4-2.4a1.2 1.2 0 0 1 1.7 1.7l-4.45 4.45a1.2 1.2 0 0 1-1.7 0L6.7 11.1a1.2 1.2 0 1 1 1.7-1.7l2.4 2.4V4.2A1.2 1.2 0 0 1 12 3zM4.8 18.8h14.4a1.1 1.1 0 1 1 0 2.2H4.8a1.1 1.1 0 1 1 0-2.2z" /></symbol>
      </defs>
    </svg>
  );
}

export function Icon({ name, size, filled }: { name: IconName; size?: 'xs' | 'sm' | 'lg'; filled?: boolean }) {
  const useFilled = Boolean(filled && FILLED_SET.has(name));
  const cls = [
    'ic',
    size || '',
    useFilled ? 'filled' : ''
  ].filter(Boolean).join(' ');
  return (
    <svg class={cls} aria-hidden="true">
      <use href={`#i-${name}${useFilled ? '-f' : ''}`} />
    </svg>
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
