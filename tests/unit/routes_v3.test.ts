import { describe, expect, it } from 'vitest';
import { navTabForRoute, parseRoute, routeToPath } from '../../src/app/router';

const parse = (path: string, needsSetup = false) => parseRoute(new URL(path, 'https://sgou-slm-database.vercel.app'), needsSetup);

describe('v3 4-tab router & full legacy redirect compatibility', () => {
  it('maps canonical v3 routes cleanly', () => {
    expect(parse('/')).toEqual({ name: 'study' });
    expect(parse('/', true)).toEqual({ name: 'setup' });
    expect(parse('/explore')).toEqual({ name: 'explore', level: '' });
    expect(parse('/explore?level=PG')).toEqual({ name: 'explore', level: 'PG' });
    expect(parse('/desk')).toEqual({ name: 'desk', tab: 'notes' });
    expect(parse('/desk?tab=offline')).toEqual({ name: 'desk', tab: 'offline' });
    expect(parse('/desk?tab=assignments')).toEqual({ name: 'desk', tab: 'assignments' });
    expect(parse('/desk/assignments')).toEqual({ name: 'assignments' });
    expect(parse('/desk/assignments/d123')).toEqual({ name: 'assignmentEditor', id: 'd123' });
    expect(parse('/settings')).toEqual({ name: 'settings' });
    expect(parse('/course/b21ca07dc?prog=bca')).toEqual({ name: 'course', code: 'B21CA07DC', prog: 'bca' });
  });

  it('preserves all legacy v1/v2 routes and query/hash links', () => {
    expect(parse('/browse?level=FYUG')).toEqual({ name: 'explore', level: 'FYUG' });
    expect(parse('/library?tab=dl')).toEqual({ name: 'desk', tab: 'offline' });
    expect(parse('/me')).toEqual({ name: 'settings' });
    expect(parse('/assignments')).toEqual({ name: 'assignments' });
    expect(parse('/view/B21EG01LC')).toEqual({ name: 'course', code: 'B21EG01LC' });
    expect(parse('/subject/B21EG01LC')).toEqual({ name: 'course', code: 'B21EG01LC' });
    expect(parse('/?course=B21EG01LC')).toEqual({ name: 'course', code: 'B21EG01LC' });
    expect(parse('/?type=slm')).toEqual({ name: 'materialList', kind: 'book' });
    expect(parse('/?type=pyq')).toEqual({ name: 'materialList', kind: 'paper' });
    expect(parse('/search/asg')).toEqual({ name: 'search', query: '', assignmentNotice: true });
    expect(parse('/#c0-1')).toEqual({ name: 'course', key: '0-1' });
    expect(parse('/#p2-s3')).toEqual({ name: 'programme', progId: '2', sem: 3 });
  });

  it('assigns every route to one of the 4 primary tabs', () => {
    expect(navTabForRoute({ name: 'study' })).toBe('study');
    expect(navTabForRoute({ name: 'explore' })).toBe('explore');
    expect(navTabForRoute({ name: 'programme', progId: 'bca' })).toBe('explore');
    expect(navTabForRoute({ name: 'search', query: '' })).toBe('explore');
    expect(navTabForRoute({ name: 'desk', tab: 'offline' })).toBe('desk');
    expect(navTabForRoute({ name: 'assignments' })).toBe('desk');
    expect(navTabForRoute({ name: 'settings' })).toBe('settings');
  });

  it('round-trips canonical paths', () => {
    expect(routeToPath({ name: 'explore', level: 'UG' })).toBe('/explore?level=UG');
    expect(routeToPath({ name: 'desk', tab: 'offline' })).toBe('/desk?tab=offline');
    expect(routeToPath({ name: 'assignments' })).toBe('/desk/assignments');
    expect(routeToPath({ name: 'settings' })).toBe('/settings');
  });
});
