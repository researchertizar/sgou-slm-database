/** Recoverable route and service failure screens; each state should offer a useful path back into the app. */
import { escHtml } from '../data/client';
import { icon } from '../ui/icons';

export function renderNotFoundScreen(path: string): string {
  return `
    <div class="px" style="padding-top:14px">
      <div class="err-page">
        <span class="err-code">HTTP 404</span>
        <h1>Page not found in SGOU Archive</h1>
        <p>We couldn\u2019t match <code>${escHtml(path)}</code> to any subject, programme, or paper in the catalogue.</p>
        <div class="err-acts">
          <button class="btn sm" data-nav="/">Go to Home</button>
          <button class="btn out sm" data-nav="/search">${icon('search', 's')}Search Catalogue</button>
          <button class="btn out sm" data-nav="/library?tab=dl">${icon('dl', 's')}Offline Library</button>
        </div>
      </div>
    </div>
    <div class="pad-b"></div>`;
}

export function renderServiceErrorScreen(statusCode: number | string, detail?: string): string {
  return `
    <div class="px" style="padding-top:14px">
      <div class="err-page">
        <span class="err-code">HTTP ${escHtml(String(statusCode))}</span>
        <h1>${statusCode === 503 ? 'Service temporarily unavailable' : 'Unable to load catalogue'}</h1>
        <p>${escHtml(detail || 'Could not reach the archive right now. Retry or inspect your saved offline textbooks.')}</p>
        <div class="err-acts">
          <button class="btn sm" id="retryCatalogBtn">${icon('sync', 's')}Retry</button>
          <button class="btn out sm" data-nav="/library?tab=dl">${icon('dl', 's')}Offline Library</button>
        </div>
      </div>
    </div>
    <div class="pad-b"></div>`;
}
