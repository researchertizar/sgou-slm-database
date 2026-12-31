/** Pure URL <-> Route mapping for SGOU Scholar v3 (4-tab Study Desk IA + full legacy redirect parity). */
import type { DeskTab, Level, NavTab, Route } from '../core/types';

function normalizeLevel(raw: string | null): Level | 'star' | '' | undefined {
  if (!raw) return undefined;
  const up = raw.trim().toUpperCase();
  if (up === 'FYUG' || up === 'UG' || up === 'PG') return up;
  if (raw.trim().toLowerCase() === 'star') return 'star';
  return '';
}

function normalizeDeskTab(raw: string | null): DeskTab {
  if (raw === 'dl' || raw === 'offline') return 'offline';
  if (raw === 'assignments' || raw === 'asg') return 'assignments';
  return 'notes';
}

export function navTabForRoute(route: Route, fallback: NavTab = 'study'): NavTab {
  switch (route.name) {
    case 'study': return 'study';
    case 'explore':
    case 'programme':
    case 'search':
    case 'materialList':
      return 'explore';
    case 'desk':
    case 'assignments':
    case 'assignmentEditor':
      return 'desk';
    case 'settings':
    case 'profile':
      return 'settings';
    case 'course':
      return fallback;
    default:
      return 'study';
  }
}

export function parseRoute(url: URL, needsSetup = false): Route {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const params = url.searchParams;

  // Legacy query links
  const legacyCourse = params.get('course') ?? params.get('code');
  if (legacyCourse) {
    const prog = params.get('prog') || undefined;
    const key = params.get('k') || undefined;
    return { name: 'course', code: legacyCourse.trim().toUpperCase(), ...(prog ? { prog } : {}), ...(key ? { key } : {}) };
  }

  const legacyType = params.get('type')?.trim().toLowerCase();
  if (legacyType === 'slm' || legacyType === 'book') return { name: 'materialList', kind: 'book' };
  if (legacyType === 'pyq' || legacyType === 'paper') return { name: 'materialList', kind: 'paper' };
  if (legacyType === 'assignment' || legacyType === 'asg') return { name: 'search', query: '', assignmentNotice: true };

  const legacyLevel = normalizeLevel(params.get('level'));
  if (legacyLevel !== undefined && path === '/') return { name: 'explore', level: legacyLevel };

  const legacySearch = params.get('search') ?? params.get('q');
  if (legacySearch !== null && (path === '/' || path === '/search')) return { name: 'search', query: legacySearch };

  // Legacy hash URLs from v1 prototype
  const hash = url.hash.replace(/^#/, '');
  if (hash && path === '/') {
    if (hash === 'onb') return { name: 'setup' };
    if (hash === 'home') return { name: 'study' };
    if (hash === 'browse') return { name: 'explore', level: '' };
    if (hash === 'search') return { name: 'search', query: '' };
    if (hash === 'library') return { name: 'desk', tab: 'notes' };
    if (hash === 'me') return { name: 'settings' };
    if (hash === 't-book') return { name: 'materialList', kind: 'book' };
    if (hash === 't-paper') return { name: 'materialList', kind: 'paper' };
    if (hash === 't-asg') return { name: 'search', query: '', assignmentNotice: true };
    const mc = hash.match(/^c(\d+-\d+)$/);
    if (mc?.[1]) return { name: 'course', key: mc[1] };
    const mp = hash.match(/^p(\d+)(?:-s(\d+))?$/);
    if (mp?.[1]) return { name: 'programme', progId: mp[1], sem: mp[2] ? Number(mp[2]) : undefined };
  }

  // Canonical v3 routes + clean v2 aliases
  if (path === '/' || path === '/index.html') return needsSetup ? { name: 'setup' } : { name: 'study' };
  if (path === '/setup') return { name: 'setup' };
  if (path === '/explore' || path === '/browse') return { name: 'explore', level: legacyLevel ?? '' };
  if (path === '/search') return { name: 'search', query: params.get('q') ?? '' };
  if (path === '/search/book') return { name: 'materialList', kind: 'book' };
  if (path === '/search/paper') return { name: 'materialList', kind: 'paper' };
  if (path === '/search/asg' || path === '/search/assignment') return { name: 'search', query: '', assignmentNotice: true };
  if (path === '/desk' || path === '/library') return { name: 'desk', tab: normalizeDeskTab(params.get('tab')) };
  if (path === '/desk/assignments' || path === '/assignments') return { name: 'assignments' };
  const asgMatch = path.match(/^\/(?:desk\/)?assignments\/([^/]+)$/);
  if (asgMatch?.[1]) return { name: 'assignmentEditor', id: decodeURIComponent(asgMatch[1]) };
  if (path === '/settings' || path === '/me') return { name: 'settings' };
  if (path === '/profile' || path === '/settings/profile') return { name: 'profile' };

  if (path === '/view' || path === '/view.html') {
    const hashCode = decodeURIComponent(url.hash.replace(/^#\/?/, '')).trim();
    if (hashCode) return { name: 'course', code: hashCode.toUpperCase() };
    return { name: 'study' };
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
      name: 'course',
      ...(/^\d+-\d+$/.test(rawSeg) ? {} : { code: rawSeg.toUpperCase() }),
      ...(prog ? { prog } : {}),
      ...(key ? { key } : {})
    };
  }

  return { name: 'notFound', path };
}

export function routeToPath(route: Route): string {
  switch (route.name) {
    case 'study': return '/';
    case 'setup': return '/setup';
    case 'explore': return route.level ? `/explore?level=${encodeURIComponent(route.level)}` : '/explore';
    case 'programme': return `/programme/${encodeURIComponent(route.progId)}${route.sem ? `?sem=${route.sem}` : ''}`;
    case 'course': {
      const base = route.code ? `/course/${encodeURIComponent(route.code)}` : `/course/${encodeURIComponent(route.key ?? '')}`;
      const qs = new URLSearchParams();
      if (route.prog) qs.set('prog', route.prog);
      if (route.key) qs.set('k', route.key);
      const s = qs.toString();
      return s ? `${base}?${s}` : base;
    }
    case 'search': return route.query ? `/search?q=${encodeURIComponent(route.query)}` : '/search';
    case 'materialList': return `/search/${route.kind}`;
    case 'desk': return route.tab === 'notes' ? '/desk' : `/desk?tab=${route.tab}`;
    case 'assignments': return '/desk/assignments';
    case 'assignmentEditor': return `/desk/assignments/${encodeURIComponent(route.id)}`;
    case 'settings': return '/settings';
    case 'profile': return '/profile';
    case 'reader': {
      const qs = new URLSearchParams();
      if (route.spec) qs.set('spec', route.spec);
      if (route.url) qs.set('url', route.url);
      if (route.title) qs.set('title', route.title);
      if (route.page && route.page > 1) qs.set('page', String(route.page));
      const s = qs.toString();
      return s ? `/reader?${s}` : '/reader';
    }
    case 'notFound': return route.path || '/404';
  }
}

export function routeKey(route: Route): string {
  switch (route.name) {
    case 'programme': return `prog:${route.progId}:${route.sem ?? ''}`;
    case 'course': return `course:${route.code ?? ''}:${route.prog ?? route.key ?? ''}`;
    case 'search': return `search:${route.query ?? ''}`;
    case 'materialList': return `mat:${route.kind}`;
    case 'explore': return `explore:${route.level ?? ''}`;
    case 'desk': return `desk:${route.tab}`;
    case 'assignmentEditor': return `asg:${route.id}`;
    case 'notFound': return `nf:${route.path}`;
    default: return route.name;
  }
}
