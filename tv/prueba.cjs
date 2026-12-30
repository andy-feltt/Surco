// Desde surco, después de preparar la app y el servidor: node tv/prueba.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const root = path.dirname(__dirname);
const target = path.join(fs.realpathSync(__dirname), 'target');
const id = 'pc0000000000000001';
const song = { name: 'Canción compartida', artist: 'Artista local', favorite: false, version: 1 };
const lyricPath = '/sync/lyrics/' + id;
const lines = ['Primera línea', 'Segunda línea', 'Tercera línea'].map((text, i) => ({ ms: i * 10000, text }));
const replacement = [{ ms: 1500, text: 'Texto' }, { ms: 9000, text: 'Texto dos' }];
const hd = { width: 1280, height: 720 };
const fullHD = { width: 1920, height: 1080 };
const streamPath = /^\/tv\/stream\/[0-9a-f]{32,}\.mp3$/i;

async function waitFor(label, test, timeout = 12000) {
  const start = Date.now();
  while (!await test()) {
    assert(Date.now() - start < timeout, 'Tiempo agotado esperando ' + label);
    await sleep(150);
  }
}

async function checkLayout(page, selectors, screenshot) {
  for (const viewport of [fullHD, hd]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const clipped = await page.evaluate(selectors => {
      const controls = ['#prev', '#play', '#next', '#showLyrics', '#seek', '#repeat', '#shuffle'];
      return controls.concat(selectors).filter(selector => {
        const elements = document.querySelectorAll(selector);
        return !elements.length || [...elements].some(element => {
          const r = element.getBoundingClientRect();
          return !r.width || !r.height || r.left < -1 || r.top < -1 ||
            r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
        });
      });
    }, selectors);
    assert.deepEqual(clipped, [], 'Elementos fuera de pantalla a ' + viewport.width + ' px');
    if (screenshot && viewport === fullHD) {
      await page.screenshot({ path: path.join(target, screenshot), animations: 'disabled' });
    }
  }
  await page.setViewportSize(fullHD);
}

async function checkApp(browser, base, key, api) {
  const context = await browser.newContext({ viewport: fullHD, serviceWorkers: 'block' });
  const errors = [];
  let searches = 0, duration;
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== base, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === 'https://lrclib.net' && url.pathname === '/api/search' && request.method() === 'GET') {
      searches++;
      const headers = await request.allHeaders();
      if ('x-surco-key' in headers || JSON.stringify(headers).toLowerCase().includes(key) ||
          request.url().toLowerCase().includes(key)) errors.push('Se adjuntó la clave de Surco a la consulta de letra');
      if (url.searchParams.get('track_name') !== song.name || url.searchParams.get('artist_name') !== song.artist ||
          url.searchParams.size !== 2) errors.push('Parámetros incorrectos al buscar en LRCLIB');
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: [{
          id: 17, trackName: song.name, artistName: song.artist, albumName: 'Disco de prueba',
          duration, instrumental: false, syncedLyrics: '[00:01.50]Texto\n[00:09.00]Texto dos'
        }]
      });
    }
    errors.push('Petición fuera del servidor de prueba');
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.url().toLowerCase().includes(key)) errors.push('La clave de la PC apareció en una URL');
  });
  const el = selector => page.locator(selector);
  const press = key => page.keyboard.press(key);
  const playing = previous => page.waitForFunction(previous => {
    const audio = document.querySelector('audio#music');
    return !audio.paused && audio.currentSrc !== previous && audio.currentTime > 0.2 && audio.readyState >= 2;
  }, previous);
  const checkReading = async text => {
    await el('#lyricView').waitFor();
    await el('#verses').filter({ hasText: text }).waitFor();
    await el('#tools').waitFor();
    assert.equal(await el('#tools').getAttribute('aria-expanded'), 'false');
    for (const selector of ['#timing', '#source', '#earlier', '#later', '#changeLyric', '#matches']) {
      assert(await el(selector).isHidden(), selector + ' visible sin abrir los ajustes de letra');
    }
  };
  const openLyrics = async text => {
    await el('#showLyrics').click();
    await checkReading(text);
  };
  await page.goto(pathToFileURL(path.join(target, 'app', 'index.html')).href);
  await el('#play:focus').waitFor();
  assert.match(await el('#title').textContent(), /marea baja/i);
  await checkLayout(page, ['#deck', '#title', '#favorite', '#library', '#tracks button', '#connectView'], 'TV-Inicio.png');
  await press('ArrowLeft');
  await el('#prev:focus').waitFor();
  await press('ArrowRight');
  await el('#play:focus').waitFor();
  await press('Enter');
  await playing('');
  const demo = await el('audio#music').evaluate(audio => audio.currentSrc);
  await press('Enter');
  await page.waitForFunction(() => document.querySelector('#music').paused);
  for (let i=0; i<3; i++) await press('ArrowRight');
  await el('#seek:focus').waitFor();
  await press('Enter');
  await press('ArrowRight');
  assert(await el('#music').evaluate(a => a.currentTime >= 10));
  await press('Enter');
  await press('ArrowRight');
  await press('Enter');
  await press('ArrowUp');
  await el('#tools:focus').waitFor();
  await press('Enter');
  await el('#timing').waitFor();
  const lgBack = () => page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:461})));
  await lgBack();
  await el('#timing').waitFor({state:'hidden'});
  await lgBack();
  await el('#library').waitFor();
  await el('#music').evaluate(audio => { audio.currentTime = 27.5; });
  await openLyrics('Hay una calle bajo el agua');
  await checkLayout(page, ['#verses', '#tools', '#closeLyrics'], 'TV-Letra.png');
  await press('Escape');
  await el('#library').waitFor();
  await el('#connectView').click();
  await checkLayout(page, ['#address', '#code', '#connect', '#syncStatus']);
  await press('Escape');
  await el('#library').waitFor();

  // A partir de aquí nunca se guardan imágenes de la pantalla de vinculación.
  await el('#connectView').click();
  await el('#address').fill(base);
  await el('#code').fill(key);
  await el('#connect').click();
  const track = el('#tracks button[data-id="' + id + '"]');
  await track.waitFor({ state: 'attached' });
  if (await el('#address').isVisible()) await press('Escape');
  await track.waitFor();
  for (const search of [false,true]) {
    if (search) await el('#find').click();
    await checkLayout(page, ['#tracks button','#pages']);
    assert(await page.evaluate(() => document.querySelector('#tracks').getBoundingClientRect().bottom <
      document.querySelector('#pages').getBoundingClientRect().top),'Paginación encima de las pistas');
    await el('#after').click();
    assert.match(await el('#page').innerText(), /^2 /);
    await el('#before').click();
    if (search) {
      await el('#query').fill('cancion compartida');
      assert.equal(await el('#tracks button').count(),1);
      await press('Escape');
    }
  }
  const [ticket, response] = await Promise.all([
    page.waitForResponse(r => r.url() === base + '/tv/play/' + id && r.request().method() === 'POST'),
    page.waitForResponse(r => r.url().startsWith(base + '/tv/stream/') && r.request().method() === 'GET'),
    track.click()
  ]);
  assert.equal(ticket.status(), 200);
  assert((await ticket.request().allHeaders())['x-surco-key'] === key, 'Falta autenticar la preparación de la pista');
  const { path: relative } = await ticket.json();
  assert(streamPath.test(relative) && !relative.includes(key), 'La ruta debe llevar solo el permiso temporal');
  assert(response.url() === base + relative, 'El audio debe proceder de la misma PC');
  const mediaHeaders = await response.request().allHeaders();
  assert(!('x-surco-key' in mediaHeaders), 'El reproductor nativo solo necesita el permiso');
  assert([200, 206].includes(response.status()));
  assert.match(response.headers()['content-type'], /^audio\/mpeg/);
  assert.equal(response.headers()['accept-ranges'], 'bytes');
  await playing(demo);
  assert(await el('#music').evaluate(a => a.currentSrc) === response.url(), 'Se esperaba reproducción HTTP nativa');
  await el('#play').click();
  await page.waitForFunction(() => document.querySelector('#music').paused);
  const pausedAt = await el('#music').evaluate(a => a.currentTime);
  await el('#seek').focus();
  await press('Enter');
  await press('ArrowRight');
  await press('Enter');
  await page.waitForFunction(at => {
    const a = document.querySelector('#music');
    return a.paused && !a.seeking && Math.abs(a.currentTime - at - 10) < 0.5;
  }, pausedAt);
  await el('#play').click();
  await page.waitForFunction(at => {
    const a = document.querySelector('#music');
    return !a.paused && a.currentTime > at + 10.2;
  }, pausedAt);
  assert.equal(await el('#title').textContent(), song.name);
  assert.equal(await el('#artist').textContent(), song.artist);
  await el('#favorite[aria-pressed="false"]').click();
  await el('#favorite[aria-pressed="true"]').waitFor();
  await waitFor('la favorita en el servidor', async () => (await api('/sync', { tracks: {} })).tracks[id].favorite);
  await openLyrics(lines[0].text);
  for (const { text } of lines) assert((await el('#verses').textContent()).includes(text));
  await el('#tools').click();
  await el('#timing').waitFor();
  assert.equal(await el('#tools').getAttribute('aria-expanded'), 'true');
  await checkLayout(page, ['#verses', '#tools', '#source', '#changeLyric', '#earlier', '#offset', '#later']);
  for (const [button, offset] of [['#later', 500], ['#earlier', 0]]) {
    await el(button).click();
    await waitFor('la sincronía de ' + offset + ' ms', async () => (await api(lyricPath)).offset === offset);
  }
  assert.deepEqual((await api(lyricPath)).lines, lines);
  await el('#tools').click();
  await el('#timing').waitFor({ state: 'hidden' });
  await checkReading(lines[0].text);

  // La búsqueda requiere una acción explícita y nunca sale a Internet.
  await el('#tools').click();
  duration = await el('#music').evaluate(audio => Math.round(audio.duration));
  assert.equal(searches, 0);
  await el('#changeLyric').click();
  await el('#matches button').first().waitFor();
  assert.equal(searches, 1);
  assert.deepEqual(errors, []);
  await checkLayout(page, ['#matches button']);
  await el('#matches button').first().click();
  await checkReading(replacement[1].text);
  await waitFor('la letra de LRCLIB en la PC', async () => (await api(lyricPath)).source === 'LRCLIB');
  const updated = await api(lyricPath);
  assert.deepEqual(updated.lines, replacement);
  assert.equal(updated.offset, 0);
  assert.deepEqual(await el('#verses .verse').allTextContents(), replacement.map(line => line.text));
  for (const line of replacement) {
    await el('#music').evaluate((audio, ms) => { audio.currentTime = ms / 1000 + 0.1; }, line.ms);
    await page.waitForFunction(text => document.querySelector('#verses .verse.active')?.textContent === text, line.text);
  }
  await el('#tools').click();
  await el('#source').filter({ hasText: 'LRCLIB' }).waitFor();
  await el('#timing').waitFor();
  await el('#tools').click();
  await press('Escape');
  await el('#library').waitFor();

  // Una recarga conserva la vinculación hasta que el usuario la elimina.
  await page.reload();
  await track.waitFor();
  await el('#connectView').click();
  await el('#forget').click();
  await el('#forget').waitFor({ state: 'hidden' });
  assert.equal(await el('#address').inputValue(), '');
  assert.equal((await el('#code').inputValue()).length, 0);
  assert(await page.evaluate(() => localStorage.getItem('surco.pc') === null));
  await press('Escape');
  await el('#library').waitFor();
  assert.equal(await track.count(), 0);
  assert.match(await el('#title').textContent(), /marea baja/i);
  assert.equal(searches, 1);
  assert.deepEqual(errors, []);
  await context.close();
}

// Fallos de transporte que Edge no presenta normalmente. El reproductor,
// el MP3, la decodificación y el reloj de Web Audio siguen siendo reales.
async function checkRecovery(browser, base, key, mode) {
  const context = await browser.newContext({ viewport: hd, serviceWorkers: 'block' });
  const errors = [];
  let tickets = 0, denied = 0, downloads = 0;
  try {
    await context.route(url => /^https?:$/.test(url.protocol), async route => {
      const request = route.request(), url = new URL(request.url());
      if (mode === 'demo' || url.origin !== base || request.url().toLowerCase().includes(key)) {
        errors.push('Destino no autorizado o clave en la URL');
        return route.abort();
      }
      if (request.method() === 'OPTIONS') return route.continue();
      if (mode === 'legacy' && url.pathname === '/health') {
        return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' },
          json: { ok: true, name: 'Surco', sync: 1, lyrics: 1, tv: 1 } });
      }
      if (url.pathname === '/tv/play/' + id) tickets++;
      if (streamPath.test(url.pathname)) {
        denied++;
        return route.fulfill({ status: 404, body: '' });
      }
      if (url.pathname === '/tv/audio/' + id) {
        downloads++;
        if ((await request.allHeaders())['x-surco-key'] !== key) errors.push('Descarga sin autenticación');
      }
      return route.continue();
    });
    await context.addInitScript(mode => {
      window.tvTest = { badFiles: 0, badBlobs: 0, decoded: false };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (mode === 'demo' && this.src.startsWith('file:')) {
          window.tvTest.badFiles++;
          this.src = 'data:audio/mpeg;base64,AA==';
        }
        return play.call(this);
      };
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = function (source) {
        const url = create(source);
        if (source instanceof Blob) {
          window.tvTest.badBlobs++;
          URL.revokeObjectURL(url);
        }
        return url;
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args);
        if (this.buffer && this.buffer.duration > 10) window.tvTest.decoded = true;
        return result;
      };
    }, mode);
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => errors.push(error.message));
    const el = selector => page.locator(selector);
    await page.goto(pathToFileURL(path.join(target, 'app', 'index.html')).href);
    await el('#play:focus').waitFor();
    if (mode === 'demo') {
      await page.keyboard.press('Enter');
    } else {
      await el('#connectView').click();
      await el('#address').fill(base);
      await el('#code').fill(key);
      await el('#connect').click();
      const [mp3] = await Promise.all([
        page.waitForResponse(r => r.url() === base + '/tv/audio/' + id && r.request().method() === 'GET'),
        el('#tracks button[data-id="' + id + '"]').click()
      ]);
      assert.equal(mp3.status(), 200);
      assert.match(mp3.headers()['content-type'], /^audio\/mpeg/);
    }
    await page.waitForFunction(() => window.tvTest.decoded && document.querySelector('#music').paused &&
      document.querySelector('#screen.playing') && document.querySelector('#elapsed').textContent !== '0:00');
    const stats = await page.evaluate(() => window.tvTest);
    if (mode === 'demo') assert(stats.badFiles > 0, 'La prueba debe rechazar la URL local');
    else assert(stats.badBlobs > 0, 'La prueba debe rechazar la URL blob');
    assert.equal(tickets, mode === 'stream' ? 1 : 0);
    assert.equal(denied > 0, mode === 'stream');
    assert.equal(downloads, mode === 'demo' ? 0 : 1);
    await el('#play').click();
    await el('#screen.playing').waitFor({ state: 'hidden' });
    const at = await el('#elapsed').textContent();
    await sleep(1100);
    assert.equal(await el('#elapsed').textContent(), at, 'La pausa debe detener el reloj');
    await el('#play').click();
    await page.waitForFunction(at => document.querySelector('#screen.playing') &&
      document.querySelector('#elapsed').textContent !== at, at);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function main() {
  assert.equal(fs.realpathSync(target), target);
  fs.accessSync(path.join(target, 'app', 'index.html'));
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const key = randomBytes(6).toString('hex');
  const api = async (route, body, method = body ? 'POST' : 'GET') => {
    const response = await fetch(base + route, {
      method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'X-Surco-Key': key, 'Content-Type': 'application/json' }
    });
    assert(response.ok, method + ' ' + route + ' devolvió ' + response.status);
    return response.json();
  };
  const temp = fs.mkdtempSync(path.join(target, 'servidor-'));
  let server, browser;
  try {
    const data = path.join(temp, 'datos');
    const exe = path.join(temp, 'SurcoServidor.exe');
    fs.copyFileSync(path.join(root, 'Servidor', 'SurcoServidor.exe'), exe);
    fs.mkdirSync(path.join(data, 'Audio'), { recursive: true });
    fs.writeFileSync(path.join(data, 'clave.txt'), key);
    fs.copyFileSync(path.join(root, 'demo', 'demo1.opus'), path.join(data, 'Audio', id + '.opus'));
    const env = { ...process.env, SURCO_IP: '127.0.0.1', SURCO_PORT: String(port), SURCO_DATA: data, SURCO_OCULTO: '1' };
    delete env.SPOTIFY_ACCESS_TOKEN;
    server = spawn(exe, [], { cwd: temp, env, windowsHide: true, stdio: 'ignore' });
    await once(server, 'spawn');
    await waitFor('el servidor temporal', async () => {
      assert.equal(server.exitCode, null, 'Falló el servidor de prueba. Revisa ffmpeg, yt-dlp y curl.');
      const health = await api('/health').catch(error => {
        if (error.cause?.code !== 'ECONNREFUSED') throw error;
      });
      if (!health) return false;
      assert.equal(health.tv, 1, 'Actualiza la compilación de SurcoServidor.exe');
      assert.equal(health.tvStream, 1, 'Se necesita SurcoServidor 1.6.1 con reproducción HTTP nativa');
      return true;
    }, 45000);
    const tracks = { [id]:song };
    for (let i=2;i<=9;i++) {
      const extra='pc000000000000000'+i;
      fs.copyFileSync(path.join(data,'Audio',id+'.opus'),path.join(data,'Audio',extra+'.opus'));
      tracks[extra]={...song,name:'Tema de prueba '+i+' muy largo'.repeat(20)};
    }
    const catalog = await api('/sync', { tracks });
    assert.deepEqual(catalog.tracks[id], song);
    await api(lyricPath, { source: 'Archivo', offset: 0, version: Date.now() - 60000,
      revision: 1, instrumental: false, lines }, 'PUT');
    browser = await chromium.launch({
      channel: 'msedge', headless: true, args: ['--mute-audio', '--disable-background-networking', '--no-proxy-server']
    });
    await checkApp(browser, base, key, api);
    for (const mode of ['demo', 'stream', 'legacy']) {
      await checkRecovery(browser, base, key, mode);
      console.log('Recuperación por Web Audio verificada (' + mode + ').');
    }
    console.log('TV verificada en Edge a 1080p y 720p. Audio HTTP, mando, vinculación, favoritas y letras correctos.');
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
      assert.equal(path.dirname(fs.realpathSync(temp)), target);
      assert.equal(fs.realpathSync(temp), temp);
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
