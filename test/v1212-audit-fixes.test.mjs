import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { createCodexFlowController } from '../src/client/features/codex-flow.js'
import { createHomePlaqueController } from '../src/client/features/home-plaque.js'
import { createStrictInputFocusGuard } from '../src/client/features/strict-input-focus.js'
import { apply as applyHost, safeResolveWallpaperFile } from '../src/host/index.js'
import { createHostHotReloadBridge } from '../src/client/hot-reload.js'
import { createConvReorderController } from '../src/client/features/conv-reorder.js'
import { createConflictGuardController } from '../src/client/features/conflict-guard.js'
import { createOmniPreviewController } from '../src/client/features/omni-preview.js'
import { aggregateAllSessions } from '../src/client/features/session-telemetry.js'
import { computeBottomRightAvoidance } from '../src/client/features/reading-nav.js'
import { createSidePanelVtabsController } from '../src/client/features/side-panel-vtabs.js'
import { createMatrixRippleController } from '../src/client/features/matrix-ripple.js'
import { createConvAuraController } from '../src/client/features/conv-aura.js'
import { createNonGitDiffController } from '../src/client/features/non-git-diff.js'
import { createOverviewCardController } from '../src/client/features/overview-card.js'
import { createHeaderBarController } from '../src/client/features/header-bar.js'
import { createTurnRailController } from '../src/client/features/turn-rail.js'
import { createChatFileChipsController } from '../src/client/features/chat-file-chips.js'
import { prismSettingIndex, prismSettingsSearch } from '../src/client/dock-tools.js'
import { DEFAULT_CONFIG } from '../src/shared/config-schema.js'
import { MESSAGES } from '../src/shared/i18n.js'

const require = createRequire(import.meta.url)
let JSDOM = null
try { ({ JSDOM } = require('jsdom')) } catch { JSDOM = null }
const jsdomTest = (name, fn) => test(name, { skip: !JSDOM && 'jsdom devDependency not installed' }, fn)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function makeStore(initial = {}) {
  let state = { ...DEFAULT_CONFIG, ...initial }
  const subs = new Set()
  return {
    get: () => state,
    update(patch) {
      state = { ...state, ...patch }
      for (const fn of [...subs]) fn(state)
    },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

function withDomGlobals(win, fn) {
  const keys = [
    'window', 'document', 'Node', 'Element', 'HTMLElement', 'HTMLButtonElement',
    'HTMLTextAreaElement', 'HTMLInputElement', 'MutationObserver', 'Event',
    'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'getComputedStyle',
    'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame',
  ]
  const prev = new Map()
  for (const k of keys) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k))
    const val = k === 'window'
      ? win
      : k === 'requestAnimationFrame'
        ? (cb) => setTimeout(() => cb(Date.now()), 0)
        : k === 'cancelAnimationFrame'
          ? (id) => clearTimeout(id)
          : win[k]
    if (val !== undefined) {
      Object.defineProperty(globalThis, k, { value: val, configurable: true, writable: true })
    }
  }
  const restore = () => {
    for (const [k, desc] of prev.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc)
      else delete globalThis[k]
    }
  }
  try {
    const out = fn()
    if (out && typeof out.then === 'function') {
      return out.finally(restore)
    }
    restore()
    return out
  } catch (err) {
    restore()
    throw err
  }
}

jsdomTest('P0-1: codex-flow does not self-trigger a 10Hz pill rebuild loop', async () => {
  const dom = new JSDOM(`<!doctype html><body><div id="turn">
    <div data-step-process data-status="done">s1</div>
    <div data-step-process data-status="done">s2</div>
    <div data-step-process data-status="done">s3</div>
  </div></body>`, { url: 'https://example.invalid/' })
  await withDomGlobals(dom.window, async () => {
    const store = makeStore({ enabled: true, codexFlow: true })
    const ctrl = createCodexFlowController(store, { document: dom.window.document })
    try {
      ctrl.scan()
      const firstPill = dom.window.document.querySelector('.op-cf-summary-pill')
      assert.ok(firstPill, 'summary pill should mount for 3 done steps')
      let mutCount = 0
      const spy = new dom.window.MutationObserver((recs) => { mutCount += recs.length })
      spy.observe(dom.window.document.getElementById('turn'), { childList: true, subtree: true })
      await new Promise((r) => setTimeout(r, 350))
      spy.disconnect()
      const laterPill = dom.window.document.querySelector('.op-cf-summary-pill')
      assert.equal(laterPill, firstPill, 'pill node must be reused without self-triggered destruction')
      assert.equal(mutCount, 0, 'zero self-triggered DOM mutations while idle')
    } finally {
      ctrl.dispose()
    }
  })
})

test('P0-2 & P3-26: studio-panel dark-mode .mascot-lineup stays dark, import checks toggleShortcut, and missing controls exist', () => {
  const studioJs = fs.readFileSync(path.join(ROOT, 'src/client/studio-panel.js'), 'utf8')
  assert.doesNotMatch(studioJs, /\n\.mascot-lineup\s*\{\s*\r?\n\s*border-color:\s*rgba\(15,\s*23,\s*42/)
  assert.match(studioJs, /\.backdrop\[data-light="1"\]\s+\.mascot-lineup\s*\{\s*\r?\n\s*border-color:\s*rgba\(15,\s*23,\s*42/)
  assert.match(studioJs, /prismBindingProblem\('toggleShortcut',\s*next\.toggleShortcut,\s*next\)/)
  assert.match(studioJs, /t\('lblChromeMatch'\)/)
  assert.match(studioJs, /t\('lblAmbientIntensity'\)/)
  assert.match(studioJs, /t\('lblChatFileChips'\)/)

  assert.deepEqual(Object.keys(MESSAGES['zh-CN']).sort(), Object.keys(MESSAGES.en).sort())
  const idx = prismSettingIndex([
    { id: 'appearance', labelKey: 'tabAppearance' },
    { id: 'motion', labelKey: 'tabMotion' },
    { id: 'workbench', labelKey: 'tabWorkbench' },
  ])
  assert.ok(prismSettingsSearch(idx, '文件 徽章').some((e) => e.key === 'lblChatFileChips'))
  assert.ok(prismSettingsSearch(idx, '光效 强度').some((e) => e.key === 'lblAmbientIntensity'))
  assert.ok(prismSettingsSearch(idx, 'chrome').some((e) => e.key === 'lblChromeMatch'))
})

jsdomTest('P0-3 & P2-15: home-plaque releases admire mode on window pointerup, recovers after Escape, and ignores hidden Hero panes', () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div data-phase="hero" hidden><div data-conversation-scroll></div></div>
    <div data-conversation-content><div data-conversation-scroll></div></div>
  </body>`, { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    const store = makeStore({ enabled: true, wallpaperEnabled: true, wallpaperHomePlaque: true })
    let admiring = false
    const wallpaperSvc = {
      getMeta: () => ({ id: 'w1', name: 'sky.png', kind: 'image' }),
      getOpticsSnapshot: () => ({ swatches: [{ hex: '#669DF6' }] }),
      isAdmiring: () => admiring,
      toggleAdmire: () => { admiring = !admiring },
    }
    const ctrl = createHomePlaqueController(store, wallpaperSvc)
    try {
      // Hidden hero must NOT mount plaque over active conversation
      assert.equal(dom.window.document.getElementById('dsh-prism-wp-plaque'), null)

      // Now unhide hero and re-sync
      dom.window.document.querySelector('[data-phase="hero"]').hidden = false
      store.update({ wallpaperSwatchIndex: 0 })
      const plaque = dom.window.document.getElementById('dsh-prism-wp-plaque')
      assert.ok(plaque, 'plaque should mount on visible hero')
      const peekBtn = plaque.querySelector('.op-wp-plq-btn')
      peekBtn.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
      assert.equal(admiring, true)
      // Release on window (simulating pointer-events: none on plaque during admire)
      dom.window.dispatchEvent(new dom.window.Event('pointerup'))
      assert.equal(admiring, false)

      // External Escape exit must not leave peeking stuck true
      peekBtn.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
      assert.equal(admiring, true)
      admiring = false
      dom.window.dispatchEvent(new dom.window.Event('pointerup'))
      peekBtn.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
      assert.equal(admiring, true, 'peek button must work again after external exit')
      dom.window.dispatchEvent(new dom.window.Event('blur'))
      assert.equal(admiring, false)
    } finally {
      ctrl.dispose()
    }
  })
})

jsdomTest('P1-5: strict-input-focus allows Prism selection/basket/context/btw/artifact actions to focus composer', () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div data-composer-card><textarea id="ed"></textarea></div>
    <div id="dsh-prism-sel-pill"><button id="b-sel">quote</button></div>
    <div id="dsh-prism-ann-basket"><button id="b-ann">insert</button></div>
    <div id="dsh-prism-ctx-menu"><button id="b-ctx">ctx</button></div>
    <div id="dsh-prism-btw-drawer"><button id="b-btw">btw</button></div>
    <dialog id="op-prism-artifacts"><button id="b-art">path</button></dialog>
  </body>`, { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    const guard = createStrictInputFocusGuard({ doc: dom.window.document, win: dom.window })
    guard.setEnabled(true)
    const ed = dom.window.document.getElementById('ed')
    try {
      for (const id of ['b-sel', 'b-ann', 'b-ctx', 'b-btw', 'b-art']) {
        const btn = dom.window.document.getElementById(id)
        btn.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }))
        ed.focus()
        assert.equal(dom.window.document.activeElement, ed, `${id} should be allowed to focus editor`)
        ed.blur()
      }
      assert.equal(guard.getStats().blockedCount, 0)
    } finally {
      guard.destroy()
    }
  })
})

test('P1-8: host wallpaper route validates slash boundary, HEAD has zero body, malformed URL returns 400, Unicode filenames work, and Cyrene bad JSON cannot break boot', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-host-test-'))
  try {
    const unicodeFile = path.join(tmpDir, '壁纸 (1).png')
    fs.writeFileSync(unicodeFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const ok = safeResolveWallpaperFile(tmpDir, encodeURIComponent('壁纸 (1).png'))
    assert.ok(ok && ok.name === '壁纸 (1).png')
    assert.equal(safeResolveWallpaperFile(tmpDir, '../escape.png'), null)

    let registeredHandler = null
    let bootScript = ''
    applyHost({
      on(ev, cb) {
        if (ev === 'webserver/index-inject') {
          const table = []
          cb(table)
          bootScript = table.find((x) => x.kind === 'script')?.text || ''
        }
      },
      webServer: {
        register(route) {
          registeredHandler = route.handler
          return () => {}
        },
      },
    })
    assert.ok(registeredHandler)

    const callHandler = (method, url) => {
      const headers = new Map()
      let body = ''
      let ended = false
      const res = {
        statusCode: 200,
        setHeader(k, v) { headers.set(k.toLowerCase(), v) },
        end(chunk) { if (chunk) body += String(chunk); ended = true },
      }
      registeredHandler({ method, url, headers: {} }, res)
      return { statusCode: res.statusCode, headers, body, ended }
    }

    // Prefix without slash boundary must return 404
    const noSlash = callHandler('GET', '/api/dsh-obsidian-prism/wallpapersfoo.png')
    assert.equal(noSlash.statusCode, 404)

    // HEAD on list endpoint must return 200 with empty body
    const headList = callHandler('HEAD', '/api/dsh-obsidian-prism/wallpapers')
    assert.equal(headList.statusCode, 200)
    assert.equal(headList.body, '')

    // Malformed URL must return 400 without throwing
    const malformed = callHandler('GET', 'http://[invalid')
    assert.equal(malformed.statusCode, 400)

    // Malformed dsh.cyrene.v1 JSON must NOT abort Prism boot script
    if (JSDOM) {
      const dom = new JSDOM('<!doctype html><body data-ds-dark-theme></body>', {
        url: 'https://example.invalid/',
        runScripts: 'outside-only',
      })
      dom.window.localStorage.setItem('dsh.cyrene.v1', '{broken-json')
      dom.window.localStorage.setItem('dsh.obsidianPrism.v1', JSON.stringify({ enabled: true, palette: 'obsidian' }))
      dom.window.eval(bootScript)
      assert.equal(dom.window.document.documentElement.getAttribute('data-dsh-prism-boot'), 'obsidian-dark')
    } else {
      assert.match(bootScript, /try\s*\{[^}]*JSON\.parse\(cyRaw\)/)
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

jsdomTest('P1-9: chat-file-chips prefers href over title so descriptive or missing tooltips never break chip links', () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div data-chat-turn><div class="markdown-body"><a id="lnk" href="file:///C:/repo/demo.ts" title="File not found: old">demo.ts</a></div></div>
  </body>`, { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    const opened = []
    const store = makeStore({ enabled: true, chatFileChips: true, language: 'auto' })
    const ctrl = createChatFileChipsController(store, {
      document: dom.window.document,
      ctx: {
        get(name) {
          if (name === 'sidebarRight') return { mounted: { getSnapshot: () => 's1' }, openResource(u) { opened.push(u) } }
          return undefined
        },
      },
    })
    try {
      const lnk = dom.window.document.getElementById('lnk')
      assert.equal(lnk.getAttribute('data-op-chip-clickable'), '1')
      assert.equal(lnk.getAttribute('data-op-file-chip'), 'link')
      lnk.click()
      assert.ok(opened.some((u) => String(u).includes('demo.ts')), 'clicking chip must open href target despite stale missing-file title')
    } finally {
      ctrl.dispose()
    }
  })
})

jsdomTest('P1-11 & P1-14: conv-aura defaults missing ambientIntensity to 100, honors explicit 0, and swaps webgl2-locked canvas for 2D fallback', () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div data-conversation-content><div data-composer-card></div></div>
  </body>`, { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    const origCreate = dom.window.document.createElement.bind(dom.window.document)
    let swapped2d = false
    dom.window.document.createElement = (tag, opts) => {
      const el = origCreate(tag, opts)
      if (String(tag).toLowerCase() === 'canvas') {
        let lockedToWebgl = false
        el.getContext = (type) => {
          if (type === 'webgl2') {
            lockedToWebgl = true
            return {
              createShader: () => null,
              getExtension: () => ({ loseContext() {} }),
            }
          }
          if (type === '2d') {
            if (lockedToWebgl) return null
            swapped2d = true
            return {
              setTransform() {}, clearRect() {}, save() {}, restore() {},
              createRadialGradient: () => ({ addColorStop() {} }),
              fillRect() {},
            }
          }
          return null
        }
      }
      return el
    }

    const store = makeStore({ enabled: true, convAura: true, motionLevel: 'standard' })
    delete store.get().ambientIntensity
    const ctrl = createConvAuraController(store, null, { document: dom.window.document })
    try {
      assert.ok(dom.window.document.querySelector('.op-conv-aura-host'), 'missing ambientIntensity should default to 100 and mount aura')
      assert.equal(swapped2d, true, '2D fallback must swap out the webgl2-locked canvas')
      store.update({ ambientIntensity: 0 })
      assert.equal(dom.window.document.querySelector('.op-conv-aura-host'), null, 'explicit ambientIntensity=0 must tear down aura')
    } finally {
      ctrl.dispose()
    }
  })
})

jsdomTest('P1-12: conv-reorder rebinds automatically when [data-sidebar-list-area] mounts or remounts', async () => {
  const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'https://example.invalid/' })
  await withDomGlobals(dom.window, async () => {
    const now = Date.now()
    dom.window.localStorage.setItem('dsh.obsidianPrism.convOrder.v1', JSON.stringify({
      v: 1,
      groups: { 'ws:0': { ids: ['s2', 's1'], seen: { s2: now, s1: now }, updatedAt: now } },
    }))
    const store = makeStore({ enabled: true, convReorder: true })
    const ctrl = createConvReorderController(store, { document: dom.window.document, window: dom.window })
    try {
      const area = dom.window.document.createElement('div')
      area.setAttribute('data-sidebar-list-area', '1')
      const list = dom.window.document.createElement('div')
      const rows = {}
      for (const id of ['s1', 's2']) {
        const row = dom.window.document.createElement('div')
        row.setAttribute('data-row-key', id)
        row.textContent = id
        list.appendChild(row)
        rows[id] = row
      }
      area.appendChild(list)
      dom.window.document.getElementById('root').appendChild(area)
      await new Promise((r) => setTimeout(r, 40))
      assert.ok(Number(rows.s2.style.order) < Number(rows.s1.style.order), 'CSS order should place s2 before s1 after lazy mount')
    } finally {
      ctrl.dispose()
    }
  })
})

test('P2-23, P3-24, P3-25 pure regressions (zero-dep)', async () => {
  // P2-23 hot-reload rejects HTTP 200 HTML SPA fallback
  let reloaded = 0
  const bridge = createHostHotReloadBridge({
    locationLike: { reload() { reloaded += 1 } },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
      async json() { throw new SyntaxError('Unexpected token <') },
    }),
  })
  const hrRes = await bridge.reloadHost()
  assert.equal(hrRes.ok, false)
  assert.equal(hrRes.status, 'unavailable')
  assert.equal(reloaded, 0)

  // P3-24 session-telemetry excludes missing updatedAt=0 from ranged buckets
  const now = 1796370000000
  const agg = aggregateAllSessions({
    recent: {
      title: 'Recent',
      updatedAt: now - 1000,
      projectionValues: {
        tokenUsage: { uncachedInputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    },
    nodate: {
      title: 'No Date',
      updatedAt: 0,
      projectionValues: {
        tokenUsage: { uncachedInputTokens: 999, outputTokens: 999, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    },
  }, 7, now)
  assert.equal(agg.sessionCount, 1)
  assert.equal(agg.totalBilled, 150)

  // P3-25 mascot-codex-theme UTF-8 & deepy roster
  const codexThemeJs = fs.readFileSync(path.join(ROOT, 'src/client/features/mascot-codex-theme.js'), 'utf8')
  assert.equal(codexThemeJs.includes('\uFFFD'), false)
  assert.ok(codexThemeJs.includes('Закрыто'))
  assert.ok(codexThemeJs.includes('우클릭'))
  assert.match(codexThemeJs, /deepy:\s*\{\s*clawd:\s*false,\s*cat:\s*false,\s*dragon:\s*false,\s*whale:\s*true\s*\}/)
})

jsdomTest('P2-15, P2-16, P2-17, P2-18, P2-21, P2-22, P3-27 DOM regressions', async () => {
  // P2-16 reading-nav ignores data-sidebar-right-open="false"
  const domAvoid = new JSDOM('<div data-sidebar-right-open="false"></div>', { url: 'https://example.invalid/' })
  domAvoid.window.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 800, right: 1200, width: 400, height: 600 })
  assert.equal(computeBottomRightAvoidance(domAvoid.window.document, { innerWidth: 1280, innerHeight: 720 }, 16).right, 16)

  // P2-21 conflict-guard scans >6000-char stylesheets and clears attrs when disabled
  const domCg = new JSDOM(`<!doctype html><head><style id="big" data-plugin-css="custom-theme">${'/* pad */\n'.repeat(700)}:root{--dsw-alias-bg-base:#111;--dsw-alias-label-primary:#eee;--dsw-alias-brand-primary:#58f;}</style></head><body></body>`, { url: 'https://example.invalid/' })
  withDomGlobals(domCg.window, () => {
    const store = makeStore({ enabled: true, conflictMode: 'auto' })
    const cg = createConflictGuardController(store)
    try {
      assert.equal(domCg.window.document.documentElement.getAttribute('data-dsh-prism-ext-theme'), '1')
      store.update({ enabled: false })
      assert.equal(domCg.window.document.documentElement.getAttribute('data-dsh-prism-ext-theme'), null)
      assert.equal(cg.getReport().warningCount, 0)
    } finally {
      cg.dispose()
    }
  })

  // P2-22 omni-preview attaches buttons to multiple sibling <pre> blocks and reads live text
  const domOmni = new JSDOM(`<!doctype html><body><div class="markdown-body">
    <pre><code class="language-json">{"a":1,"b":2,"c":3}</code></pre>
    <pre><code class="language-csv">name,value\nalpha,10\nbeta,20</code></pre>
    <div data-streaming="true"><pre><code class="language-json">{"partial":true,"x":1}</code></pre></div>
  </div></body>`, { url: 'https://example.invalid/' })
  withDomGlobals(domOmni.window, () => {
    const store = makeStore({ enabled: true, omniPreview: true })
    const ctrl = createOmniPreviewController(null, store, { document: domOmni.window.document, window: domOmni.window })
    try {
      ctrl.scan()
      const btns = domOmni.window.document.querySelectorAll('[data-dsh-prism-omni-wb-btn="1"]')
      assert.equal(btns.length, 2, 'each non-streaming sibling <pre> must get its own workbench trigger')
    } finally {
      ctrl.dispose()
    }
  })

  // P2-17 non-git-diff ignores late resolve after dispose
  const domDiff = new JSDOM(`<!doctype html><body><div data-session-id="s1" data-cascade-id="c1"><div data-step-index="0" data-file-path="/tmp/a.js"><span data-code-action-diff="1">+1 -1</span></div></div></body>`, { url: 'https://example.invalid/' })
  await withDomGlobals(domDiff.window, async () => {
    let resolveDiff
    const store = makeStore({ enabled: true, inlineDiff: true })
    const ctrl = createNonGitDiffController({
      sessions: { active: { getSnapshot: () => 's1' } },
      languageServer: { getCodeActionDiff: () => new Promise((r) => { resolveDiff = r }) },
    }, store, { document: domDiff.window.document, window: domDiff.window })
    ctrl.scan()
    const btn = domDiff.window.document.querySelector('[data-dsh-prism-inline-diff-button="1"]')
    assert.ok(btn)
    btn.click()
    ctrl.dispose()
    resolveDiff({ diff: '@@ -1 +1 @@\n-a\n+b' })
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(domDiff.window.document.querySelector('.op-inline-diff-panel'), null)
  })

  // P2-18 side-panel-vtabs syncs toggle button on sash drag and cleans window listeners on dispose
  const domVt = new JSDOM(`<!doctype html><body><div data-sidebar-right><div role="tablist"><button role="tab">Files</button></div></div></body>`, { url: 'https://example.invalid/' })
  withDomGlobals(domVt.window, () => {
    const store = makeStore({ enabled: true, sidePanelVtabs: true })
    const ctrl = createSidePanelVtabsController(store, { document: domVt.window.document, window: domVt.window })
    ctrl.scan()
    const sash = domVt.window.document.querySelector('.op-vtabs-sash')
    const toggle = domVt.window.document.querySelector('.op-vtabs-toggle')
    assert.ok(sash && toggle)
    sash.dispatchEvent(new domVt.window.MouseEvent('pointerdown', { bubbles: true, clientX: 150 }))
    domVt.window.dispatchEvent(new domVt.window.MouseEvent('pointermove', { bubbles: true, clientX: 50 }))
    assert.equal(toggle.getAttribute('aria-pressed'), 'true')
    // Dispose mid-drag must not leak listener or write localStorage on subsequent pointerup
    ctrl.dispose()
    domVt.window.localStorage.removeItem('dsh.obsidianPrism.vtabsWidth.v1')
    domVt.window.dispatchEvent(new domVt.window.MouseEvent('pointerup', { bubbles: true }))
    assert.equal(domVt.window.localStorage.getItem('dsh.obsidianPrism.vtabsWidth.v1'), null)
  })

  // P2-19 late ctx.inject callbacks do not register after dispose (overview-card & header-bar)
  const domLate = new JSDOM('<!doctype html><body></body>', { url: 'https://example.invalid/' })
  withDomGlobals(domLate.window, () => {
    const store = makeStore({ enabled: true })
    let fireOvInject = null
    let fireHbInject = null
    let slotRegistrations = 0
    const fakeChild = {
      slots: {
        inject: (_name, fn) => { slotRegistrations += 1; fn(); return () => {} },
        register: () => () => {},
      },
      sidebarRightTabs: { register: () => () => {} },
    }
    const ov = createOverviewCardController(store, {
      inject: (_deps, fn) => { fireOvInject = fn; return () => {} },
    }, { React: { createElement: () => null, useState: (x) => [x, () => {}], useEffect: () => {} } })
    const hb = createHeaderBarController(store, {
      inject: (_deps, fn) => { fireHbInject = fn; return () => {} },
    }, { React: { createElement: () => null, useState: (x) => [x, () => {}], useEffect: () => {} } })
    ov.dispose()
    hb.dispose()
    if (fireOvInject) fireOvInject(fakeChild)
    if (fireHbInject) fireHbInject(fakeChild)
    assert.equal(slotRegistrations, 0, 'late ctx.inject callbacks after dispose must be ignored')
  })

  // P2-15 turn-rail ignores hidden background Hero pane
  const domRail = new JSDOM(`<!doctype html><body>
    <div data-phase="hero" hidden><div data-conversation-scroll></div></div>
    <div data-conversation-content><div data-conversation-scroll>
      <div data-user-message>Q1</div>
      <div data-user-message>Q2</div>
      <nav><button data-index="0"></button><button data-index="1"></button></nav>
    </div></div>
  </body>`, { url: 'https://example.invalid/' })
  withDomGlobals(domRail.window, () => {
    const store = makeStore({ enabled: true, navRail: true })
    const ctrl = createTurnRailController(store, { document: domRail.window.document, window: domRail.window })
    try {
      ctrl.sync()
      assert.ok(domRail.window.document.querySelector('[data-op-nav-owned="1"]'), 'active chat outline button must not be unmounted by hidden Hero pane')
    } finally {
      ctrl.dispose()
    }
  })

  // P3-27 matrix-ripple hides when async data-dsh-prism-wallpaper="on" arrives
  const domRip = new JSDOM('<!doctype html><body></body>', { url: 'https://example.invalid/' })
  await withDomGlobals(domRip.window, async () => {
    domRip.window.HTMLCanvasElement.prototype.getContext = () => ({
      setTransform() {}, clearRect() {}, fillText() {},
      font: '', fillStyle: '', textAlign: '', textBaseline: '',
    })
    const store = makeStore({ enabled: true, rippleMode: 'medium', motionLevel: 'standard', ambientIntensity: 100 })
    const ctrl = createMatrixRippleController(store)
    try {
      const cv = domRip.window.document.getElementById('dsh-prism-ripple')
      assert.ok(cv)
      assert.notEqual(cv.style.display, 'none')
      domRip.window.document.documentElement.setAttribute('data-dsh-prism-wallpaper', 'on')
      await new Promise((r) => setTimeout(r, 20))
      assert.equal(cv.style.display, 'none', 'async wallpaper mount must immediately hide ripple canvas')
    } finally {
      ctrl.dispose()
    }
  })
})
