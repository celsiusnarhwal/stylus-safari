/* global AbortSignal URL console fetch process */
/**
 * Runs the built extension in the real Safari via safaridriver.
 * Usage: node safari/test/e2e.mjs [folder for screenshots]
 *
 * The terminal needs the Accessibility permission to answer Safari's prompt about site access.
 */
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {
  cpSync, copyFileSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {text as readText} from 'node:stream/consumers';
import {setTimeout as sleep} from 'node:timers/promises';

const DIST = path.resolve(import.meta.dirname, '../../dist-safari-mv2');
const DIST_TEST = path.resolve(import.meta.dirname, '../build/dist-test');
const SHOTS = path.resolve(process.argv[2] || 'safari/build/screenshots');
const DRIVER_PORT = 4567;
const PORT = 8123;
const ORIGIN = `http://localhost:${PORT}`;
const ACCENT = 'rgb(18, 52, 86)';
const SPA = 'rgb(1, 2, 3)';
const NONE = 'rgba(0, 0, 0, 0)';
const USERCSS = `\
/* ==UserStyle==
@name         Safari test
@namespace    stylus-safari
@version      1.0.0
@preprocessor less
@var color accent "Accent" #123456
==/UserStyle== */
@-moz-document url-prefix("${ORIGIN}/page") {
  body { background-color: fade(@accent, 100%) !important; }
}
@-moz-document url("${ORIGIN}/page?b"), url("${ORIGIN}/page#hash") {
  html { background-color: ${SPA} !important; }
}
`;
const HTML = '<!doctype html><meta charset=utf-8><title>test</title><body>Hello';

//#region Extension pages

const remoteErrors = [];
const remoteQueue = [];
const remotePending = new Map();
let remoteId = 0;

/** Runs a command from remote.js in an extension page */
async function remote(page, cmd, ...args) {
  const id = ++remoteId;
  const job = {id, page, cmd, args};
  remoteQueue.push(job);
  const {value, failure} = await Promise.race([
    new Promise(resolve => remotePending.set(id, resolve)),
    sleep(10e3, {failure: 'timeout'}, {ref: false}),
  ]);
  remotePending.delete(id);
  if (remoteQueue.includes(job)) remoteQueue.splice(remoteQueue.indexOf(job), 1);
  if (failure) throw new Error(`${page} ${cmd} ${args}: ${failure}`);
  return value;
}

async function onRemote(req, res) {
  const {page, id, error, ...result} = JSON.parse(await readText(req));
  let reply = {};
  if (error) {
    remoteErrors.push(`${page}: ${error}`);
    console.log('  error in', page, error);
  } else if (id) {
    remotePending.get(id)?.(result);
  } else {
    const i = remoteQueue.findIndex(job => job.page === page);
    if (i >= 0) reply = remoteQueue.splice(i, 1)[0];
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(JSON.stringify(reply));
}

rmSync(DIST_TEST, {recursive: true, force: true});
cpSync(DIST, DIST_TEST, {recursive: true});
copyFileSync(path.join(import.meta.dirname, 'remote.js'), DIST_TEST + '/js/remote.js');
for (const file of globSync(DIST_TEST + '/*.html')) {
  const html = readFileSync(file, 'utf8');
  const tag = '<script src="js/remote.js"></script>';
  writeFileSync(file, html.includes('<head>') ? html.replace('<head>', '$&' + tag) : tag + html);
}

//#endregion

const server = createServer((req, res) => {
  const {pathname} = new URL(req.url, ORIGIN);
  if (pathname === '/remote')
    return onRemote(req, res).catch(() => {}); // aborted
  const isCss = pathname.endsWith('.user.css');
  res.setHeader('Content-Type', isCss ? 'text/css' : 'text/html');
  if (pathname === '/page-csp')
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'none'");
  res.end(isCss ? USERCSS
    : pathname === '/page-frame' ? HTML + '<iframe src="/page"></iframe>'
      : HTML);
}).listen(PORT);
const driver = spawn('safaridriver', ['-p', `${DRIVER_PORT}`], {stdio: 'inherit'});
/** Safari asks to allow access to the site, and the driver is blocked until that's answered */
const allower = spawn('osascript', ['-e', `
  repeat
    try
      tell application "System Events" to tell process "Safari"
        repeat with w in windows
          repeat with s in ({w} & sheets of w)
            if exists button "Always Allow" of s then
              try
                click checkbox 1 of s
              end try
              click button "Always Allow" of s
              log "Allowed access to the site"
            end if
          end repeat
        end repeat
      end tell
    end try
    delay 0.5
  end repeat`], {stdio: 'inherit'});
let session = '';
let failed = 0;

async function wd(method, cmd, body) {
  const res = await fetch(`http://localhost:${DRIVER_PORT}/session${session}${cmd}`, {
    method,
    headers: {'Content-Type': 'application/json'},
    body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
    signal: AbortSignal.timeout(session ? 10e3 : 90e3),
  });
  const text = await res.text();
  let value;
  try {
    ({value} = JSON.parse(text));
  } catch {
    throw new Error(`${method} ${cmd}: HTTP ${res.status} ${text}`);
  }
  if (!res.ok) throw new Error(`${method} ${cmd}: ${value?.error} ${value?.message}`);
  return value;
}
const go = url => wd('POST', '/url', {url});
const js = (script, ...args) => wd('POST', '/execute/sync', {script, args});
const getBg = (sel = 'body') =>
  js('return getComputedStyle(document.querySelector(arguments[0])).backgroundColor', sel);

async function until(fn, expected, timeout = 10e3) {
  let val;
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(100)) {
    try {
      val = await fn();
    } catch (err) {
      val = err;
    }
    if (typeof expected === 'function' ? expected(val) : val === expected) return val;
  }
  assert.fail(`Timed out, got ${val}, expected ${expected}`);
}

function shot(name) {
  // The whole screen because the driver has no access to the extension pages
  mkdirSync(SHOTS, {recursive: true});
  execFileSync('screencapture', ['-x', `${SHOTS}/${name}.png`]);
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed++;
    process.exitCode = 1;
    console.log(`not ok - ${name}\n  ${err.message}`);
    shot('FAILED ' + name.replace(/\W+/g, ' '));
  }
}

try {
  await until(() => fetch(`http://localhost:${DRIVER_PORT}/status`).then(r => r.ok), true);
  // The first launch of Safari on a fresh machine may be slower than the driver is ready to wait
  let created;
  for (let retry = 0; !created; retry++) {
    try {
      created = await wd('POST', '', {capabilities: {
        alwaysMatch: {browserName: 'safari', pageLoadStrategy: 'none'},
      }});
    } catch (err) {
      if (retry === 3) throw err;
      console.log('Retrying:', err.message);
    }
  }
  const {sessionId, capabilities} = created;
  session = '/' + sessionId;
  console.log(capabilities.browserName, capabilities.browserVersion, capabilities.platformName);
  await wd('POST', '/webextension', {type: 'path', path: DIST_TEST});

  const page = await wd('GET', '/window');
  await test('runs in a page and in the background', async () => {
    await go(`${ORIGIN}/page`);
    await until(getBg, NONE, 30e3);
    await until(() => remote('background', 'api', 'styles.getAll'), v => v?.length === 0, 30e3);
  });
  await test('opens the installer for a .user.css link', async () => {
    const {handle} = await wd('POST', '/window/new', {type: 'tab'});
    await wd('POST', '/window', {handle});
    await go(`${ORIGIN}/test.user.css`);
    await until(() => remote('install-usercss', 'text', 'h1'), v => /Safari test/.test(v), 20e3);
    await sleep(500);
    shot('installer');
  });
  await test('installs a style that uses Less and a variable', async () => {
    await remote('install-usercss', 'click', 'button.install');
    await until(() => remote('install-usercss', 'exists', 'button.install.installed'), true);
  });
  await wd('POST', '/window', {handle: page});
  await test('applies the style', async () => {
    await go(`${ORIGIN}/page`);
    await until(getBg, ACCENT);
  });
  await test('applies the style despite a strict CSP', async () => {
    await go(`${ORIGIN}/page-csp`);
    await until(getBg, ACCENT);
  });
  await test('applies the style in an iframe', async () => {
    await go(`${ORIGIN}/page-frame`);
    await until(() => js(`
      const win = frames[0];
      return win.getComputedStyle(win.document.body).backgroundColor;
    `), ACCENT);
  });
  await test('sees pushState, going back, and hash changes', async () => {
    await go(`${ORIGIN}/page`);
    await until(getBg, ACCENT);
    assert.equal(await getBg('html'), NONE);
    await js('history.pushState({}, "", "/page?b")');
    await until(() => getBg('html'), SPA);
    await js('history.back()');
    await until(() => getBg('html'), NONE);
    await js('location.hash = "hash"');
    await until(() => getBg('html'), SPA);
  });
  for (const name of ['page', 'page-csp']) {
    await test(`updates the open ${name} when the style is toggled`, async () => {
      await go(`${ORIGIN}/${name}`);
      await until(getBg, ACCENT);
      const [{id}] = await remote('background', 'api', 'styles.getAll');
      await remote('background', 'api', 'styles.toggle', id, false);
      await until(getBg, NONE);
      await remote('background', 'api', 'styles.toggle', id, true);
      await until(getBg, ACCENT);
    });
  }
  for (const [name, sel, url] of [
    ['manage', '.entry'],
    ['edit', '.CodeMirror-code', 'edit.html?id=1'],
    ['popup', '#installed .entry, .blocked-info'],
    ['options', '#advanced'],
  ]) {
    await test(`shows ${name}.html`, async () => {
      await remote('background', 'api', 'tabs.open', {url: url || `${name}.html`, newTab: true});
      await until(() => remote(name, 'exists', sel), true);
      await sleep(1000);
      shot(name);
    });
  }
  await test('has no errors in the extension pages', () => assert.deepEqual(remoteErrors, []));
} catch (err) {
  process.exitCode = 1;
  console.error(err);
} finally {
  if (session) await wd('DELETE', '').catch(console.error);
  allower.kill();
  driver.kill();
  server.close();
  server.closeAllConnections();
}
console.log(failed ? `${failed} failed` : 'done');
