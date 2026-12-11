/** Pure URL-to-route and route-to-URL mapping; browser history effects belong to the application shell. */
import type { Level } from '../types/catalogue';

export type Route =
  | { name: 'setup' }
  | { name: 'home' }
  | { name: 'browse'; level?: Level | 'star' | '' }
  | { name: 'programme'; progId: string; sem?: number }
  | { name: 'subject'; code?: string; key?: string; prog?: string }
  | { name: 'search'; query?: string; assignmentRemovedNotice?: boolean }
  | { name: 'materialList'; kind: 'book' | 'paper' }
  | { name: 'library'; tab?: 'saved' | 'recent' | 'dl' }
  | { name: 'me' }
  | { name: 'reader'; spec?: string; url?: string; title?: string; page?: number }
  | { name: 'notFound'; path: string };

const ROOT_NAMES = new Set(['setup', 'home', 'browse', 'search', 'library', 'me']);

export function routeDepth(route: Route): number {
  if (ROOT_NAMES.has(route.name)) return 0;
  if (route.name === 'subject') return 2;
  return 1;
}

export function tabForRoute(route: Route, fallbackTab: 'home' | 'browse' | 'search' | 'library' | 'me' = 'home'): 'home' | 'browse' | 'search' | 'library' | 'me' {
  switch (route.name) {
    case 'home':
    case 'browse':
    case 'search':
    case 'library':
    case 'me':
      return route.name;
    case 'programme':
      return 'browse';
    case 'materialList':
      return 'search';
    case 'subject':
      return fallbackTab;
    default:
      return 'home';
  }
}

function normalizeLevel(raw: string | null): Level | 'star' | '' | undefined {
  if (!raw) return undefined;
  const up = raw.trim().toUpperCase();
  if (up === 'FYUG' || up === 'UG' || up === 'PG') return up;
  if (raw.trim().toLowerCase() === 'star') return 'star';
  return '';
}

/** Parse clean History API URLs as well as legacy query/hash links. Legacy forms are checked first to preserve old shares. */
export function parseUrl(url: URL, needsSetup = false): Route {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const params = url.searchParams;

  // Legacy query parameters on root, /view, or /view.html
  const legacyCourse = params.get('course') ?? params.get('code');
  if (legacyCourse) {
    const prog = params.get('prog') || undefined;
    const key = params.get('k') || undefined;
    return {
      name: 'subject',
      code: legacyCourse.trim().toUpperCase(),
      ...(prog ? { prog } : {}),
      ...(key ? { key } : {})
    };
  }

  const legacyType = params.get('type')?.trim().toLowerCase();
  if (legacyType === 'slm' || legacyType === 'book') {
    return { name: 'materialList', kind: 'book' };
  }
  if (legacyType === 'pyq' || legacyType === 'paper') {
    return { name: 'materialList', kind: 'paper' };
  }
  if (legacyType === 'assignment' || legacyType === 'asg') {
    return { name: 'search', query: '', assignmentRemovedNotice: true };
  }

  const legacyLevel = normalizeLevel(params.get('level'));
  if (legacyLevel !== undefined && path === '/') {
    return { name: 'browse', level: legacyLevel };
  }

  const legacySearch = params.get('search') ?? params.get('q');
  if (legacySearch !== null && (path === '/' || path === '/search')) {
    return { name: 'search', query: legacySearch };
  }

  // Legacy hash URLs from prototype
  const hash = url.hash.replace(/^#/, '');
  if (hash && path === '/') {
    if (hash === 'onb') return { name: 'setup' };
    if (hash === 'browse' || hash === 'search' || hash === 'library' || hash === 'me' || hash === 'home') {
      return { name: hash };
    }
    if (hash === 't-book') return { name: 'materialList', kind: 'book' };
    if (hash === 't-paper') return { name: 'materialList', kind: 'paper' };
    if (hash === 't-asg') return { name: 'search', query: '', assignmentRemovedNotice: true };
    const mc = hash.match(/^c(\d+-\d+)$/);
    if (mc?.[1]) return { name: 'subject', key: mc[1] };
    const mp = hash.match(/^p(\d+)(?:-s(\d+))?$/);
    if (mp?.[1]) return { name: 'programme', progId: mp[1], sem: mp[2] ? Number(mp[2]) : undefined };
  }

  // Clean History API routes
  if (path === '/' || path === '/index.html') return needsSetup ? { name: 'setup' } : { name: 'home' };
  if (path === '/setup') return { name: 'setup' };
  if (path === '/browse') return { name: 'browse', level: legacyLevel ?? '' };
  if (path === '/search') return { name: 'search', query: params.get('q') ?? '' };
  if (path === '/search/book') return { name: 'materialList', kind: 'book' };
  if (path === '/search/paper') return { name: 'materialList', kind: 'paper' };
  if (path === '/search/asg' || path === '/search/assignment') {
    return { name: 'search', query: '', assignmentRemovedNotice: true };
  }
  if (path === '/library') {
    const tab = params.get('tab');
    return { name: 'library', tab: tab === 'recent' || tab === 'dl' ? tab : 'saved' };
  }
  if (path === '/me') return { name: 'me' };
  if (path === '/view' || path === '/view.html') {
    const hashCode = decodeURIComponent(url.hash.replace(/^#\/?/, '')).trim();
    if (hashCode) return { name: 'subject', code: hashCode.toUpperCase() };
    return { name: 'home' };
  }
  if (path === '/reader' || path === '/reader.html') {
    const rawPage = Number(params.get('page'));
    return {
      name: 'reader',
      spec: params.get('spec') ?? undefined,
      url: params.get('url') ?? params.get('file') ?? undefined,
      title: params.get('title') ?? undefined,
      ...(Number.isInteger(rawPage) && rawPage > 0 ? { page: rawPage } : {})
    };
  }

  const progMatch = path.match(/^\/programme\/([^/]+)$/);
  if (progMatch?.[1]) {
    const semParam = Number(params.get('sem'));
    return {
      name: 'programme',
      progId: decodeURIComponent(progMatch[1]),
      sem: Number.isInteger(semParam) && semParam > 0 ? semParam : undefined
    };
  }

  const courseMatch = path.match(/^\/(?:course|view|subject)\/([^/]+)$/);
  if (courseMatch?.[1]) {
    const prog = params.get('prog') || undefined;
    const rawSeg = decodeURIComponent(courseMatch[1]).trim();
    const key = params.get('k') || (/^\d+-\d+$/.test(rawSeg) ? rawSeg : undefined);
    return {
      name: 'subject',
      ...(/^\d+-\d+$/.test(rawSeg) ? {} : { code: rawSeg.toUpperCase() }),
      ...(prog ? { prog } : {}),
      ...(key ? { key } : {})
    };
  }

  return { name: 'notFound', path };
}

export function toPath(route: Route): string {
  switch (route.name) {
    case 'home': return '/';
    case 'setup': return '/setup';
    case 'browse': return route.level ? `/browse?level=${encodeURIComponent(route.level)}` : '/browse';
    case 'programme': return `/programme/${encodeURIComponent(route.progId)}${route.sem ? `?sem=${route.sem}` : ''}`;
    case 'subject': {
      const base = route.code
        ? `/course/${encodeURIComponent(route.code)}`
        : `/course/${encodeURIComponent(route.key ?? '')}`;
      const qs = new URLSearchParams();
      if (route.prog) qs.set('prog', route.prog);
      if (route.key) qs.set('k', route.key);
      const str = qs.toString();
      return str ? `${base}?${str}` : base;
    }
    case 'search': return route.query ? `/search?q=${encodeURIComponent(route.query)}` : '/search';
    case 'materialList': return `/search/${route.kind}`;
    case 'library': return route.tab && route.tab !== 'saved' ? `/library?tab=${route.tab}` : '/library';
    case 'me': return '/me';
    case 'reader': {
      const qs = new URLSearchParams();
      if (route.spec) qs.set('spec', route.spec);
      if (route.url) qs.set('url', route.url);
      if (route.title) qs.set('title', route.title);
      if (route.page && route.page > 1) qs.set('page', String(route.page));
      const str = qs.toString();
      return str ? `/reader?${str}` : '/reader';
    }
    case 'notFound': return route.path || '/404';
  }
}

export function routeKey(route: Route): string {
  switch (route.name) {
    case 'programme': return `prog:${route.progId}:${route.sem ?? ''}`;
    case 'subject': return `subj:${route.code ?? ''}:${route.prog ?? route.key ?? ''}`;
    case 'search': return `search:${route.query ?? ''}`;
    case 'materialList': return `mat:${route.kind}`;
    case 'browse': return `browse:${route.level ?? ''}`;
    case 'library': return `lib:${route.tab ?? 'saved'}`;
    case 'notFound': return `notfound:${route.path}`;
    default: return route.name;
  }
}
