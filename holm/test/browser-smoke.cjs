const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, resolve, sep } = require('node:path');
const { chromium } = require('playwright');

const web = resolve(__dirname, '../web');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const path = resolve(web, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!path.startsWith(web + sep)) throw new Error('outside web root');
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});

(async () => {
  await readFile(resolve(web, 'holm-storage/editor.js')); // fail early if not staged
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
    const page = await browser.newPage({ viewport: { width: 900, height: 650 }, locale: 'en-US' });
    await page.clock.setFixedTime(new Date('2026-07-15T12:00:00Z'));
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let signedIn = true;
    let upload;
    let fetched;
    const name = 'Browser smoke.png';
    const photo = '/auth/avatar?seed=test-member';
    let deliverPhoto = false;
    await page.route(url => url.origin !== origin, route => route.abort());
    await page.route('**/api/me*', route => route.fulfill(signedIn ? {
      json: { name: 'Test Member', picture: photo, accountURL: '/auth/account', logoutURL: '/auth/logout' },
    } : { status: 401, json: { loginURL: '/auth/login' } }));
    await page.route('**/auth/avatar?*', route => route.fulfill(deliverPhoto ? {
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="8" fill="blue"/></svg>',
    } : { status: 404 }));
    await page.route('**/auth/account', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>@view-transition { navigation: auto; }</style>Mock Holm account page',
    }));
    await page.route('**/auth/logout', route => {
      assert.equal(route.request().method(), 'POST');
      signedIn = false;
      return route.fulfill({ json: { ok: true } });
    });
    await page.route('**/api/drawings**', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'POST') {
        upload = { name: url.searchParams.get('name'), bytes: request.postDataBuffer() };
        return route.fulfill({ status: 201, json: { id: 'saved' } });
      }
      if (url.pathname === '/api/drawings') {
        const drawings = Array.from({ length: 99 }, (_, i) => ({ id: String(i), name: `Drawing ${i}.png` }));
        drawings.push({ id: 'saved', name: upload.name });
        return route.fulfill({ json: { drawings } });
      }
      fetched = url.pathname;
      return route.fulfill({ contentType: 'image/png', body: upload.bytes });
    });
    await page.goto(origin, { waitUntil: 'commit' });
    const avatar = page.getByRole('button', { name: 'Holm account: Test Member' });
    await avatar.getByText('TM', { exact: true }).waitFor();
    assert.equal(await avatar.locator('img').isVisible(), false);
    deliverPhoto = true;
    await page.reload({ waitUntil: 'commit' });
    await avatar.locator('img').waitFor({ state: 'visible' });
    const box = await avatar.boundingBox();
    assert.equal(box.width, 22);
    assert.equal(box.height, 22);
    await avatar.click();
    await Promise.all([
      page.waitForURL(url => url.pathname === '/auth/account'),
      page.getByRole('button', { name: 'Your Sign-Ins', exact: true }).click(),
    ]);
    await page.goBack({ waitUntil: 'commit' });
    await avatar.waitFor();

    const canvas = page.locator('canvas.main-canvas');
    const image = () => canvas.evaluate(el => el.toDataURL());
    await page.waitForFunction(() => {
      const canvas = document.querySelector('canvas.main-canvas');
      return getComputedStyle(document.documentElement).getPropertyValue('--theme-loaded').includes('classic.css') &&
        canvas?.getContext('2d').getImageData(20, 30, 1, 1).data.every(channel => channel === 255);
    });
    await canvas.click({ position: { x: 20, y: 30 }, trial: true });
    const blank = await image();
    const area = await canvas.boundingBox();
    await page.mouse.move(area.x + 20, area.y + 30);
    await page.mouse.down();
    await page.mouse.move(area.x + 40, area.y + 50, { steps: 10 });
    await page.mouse.move(area.x + 80, area.y + 15, { steps: 15 });
    await page.mouse.up();
    const marked = await image();
    assert.ok(marked !== blank, 'pencil input must change the canvas');
    await page.keyboard.press('Control+s');
    await page.locator('.save-as input.file-name').fill(name);
    const [saved] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === '/api/drawings' && res.request().method() === 'POST'),
      page.getByRole('button', { name: 'Save', exact: true }).click(),
    ]);
    assert.equal(saved.status(), 201);
    assert.equal(upload.name, name);
    assert.equal(upload.bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    await page.waitForFunction(name => document.title.startsWith(`${name} - `), name);
    await page.keyboard.press('Control+Alt+n');
    const waitForImage = data => page.waitForFunction(data => document.querySelector('canvas.main-canvas')?.toDataURL() === data, data);
    await waitForImage(blank);
    await page.keyboard.press('Control+o');
    const picker = page.locator('details', { has: page.locator('[aria-label="Saved drawings"]') });
    const summary = picker.locator('summary');
    await summary.waitFor();
    assert.equal(await picker.getAttribute('open'), null);
    await summary.click();
    const group = page.getByRole('group', { name: 'Saved drawings' });
    assert.equal(await group.getByRole('button').count(), 100);
    assert.ok(await group.evaluate(el => el.scrollHeight > el.clientHeight));
    await group.getByRole('button', { name, exact: true }).click();
    assert.equal(await picker.getAttribute('open'), null);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await waitForImage(marked);
    assert.equal(fetched, '/api/drawings/saved');

    await avatar.click();
    const beforeSignOut = page.url();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    assert.equal(page.url(), beforeSignOut);
    assert.equal(await image(), marked);
    await page.evaluate(() => {
      window.systemHookDefaults.showOpenFileDialog = () => { window.testDeviceOpen = true; return {}; };
      window.systemHookDefaults.showSaveFileDialog = () => { window.testDeviceSave = true; };
    });
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => window.testDeviceOpen === true);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => window.testDeviceSave === true);
    assert.deepEqual(errors, []);
    console.log('Browser smoke passed: avatar, account link, PNG round trip, scrollable picker, and device Open/Save after sign-out.');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
