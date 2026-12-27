import {createPreviewServer} from '../preview/server.mjs';
import {expect, test} from '@playwright/test';

export let server, origin;
// Memos carry the date in Korea; the machines of GitHub live in UTC.
// Hooks belong to the file that registers them, so each file calls this once.
export function eachWithServer() {
  test.use({timezoneId: 'Asia/Seoul'});

  test.beforeEach(async () => {
    server = createPreviewServer({count: 600});
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    origin = 'http://127.0.0.1:' + server.address().port;
  });
  test.afterEach(() => { server.closeAllConnections(); return new Promise(done => server.close(done)); });
}

export const isPhone = info => info.project.name === 'mobile';
export const cards = page => page.locator('#list .item');
export const badge = page => page.locator('#mapListingCountV825');
export const count = page => badge(page).getAttribute('data-listing-count').then(Number);
export const idOf = card => card.getAttribute('data-memo-key-v104').then(value => value.replace('property:', ''));
export const control = (request, query) => request.get(origin + '/__preview/control?' + query);
export const decoded = locator => expect.poll(() => locator.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
export async function showMap(page, info) { if (isPhone(info)) await page.locator('[data-mobile-view=map]').click(); }
export async function showList(page, info) { if (isPhone(info)) await page.locator('[data-mobile-view=list]').click(); }
export async function open(page, info, path = '/new') {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + path);
  await expect(badge(page)).toHaveAttribute('data-pending', 'false');
  await expect.poll(() => count(page)).toBeGreaterThan(0);
  await showList(page, info);
  await expect(cards(page).first()).toBeVisible();
  return errors;
}
// Index of the first marker that is not covered by a control.
export const clickable = (page, selector) => page.evaluate(query => [...document.querySelectorAll(query)].findIndex(node => {
  const box = node.getBoundingClientRect();
  return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(query) === node;
}), selector);
