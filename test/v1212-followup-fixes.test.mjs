import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { CONFIG_SCHEMA, DEFAULT_CONFIG } from '../src/shared/config-schema.js'
import { MESSAGES } from '../src/shared/i18n.js'
import { createPrismStore, syncHtmlAttributes, clearHtmlAttributes } from '../src/client/state.js'
import { createStudioPanel } from '../src/client/studio-panel.js'
import { createWallpaperController } from '../src/client/features/wallpaper.js'
import { createContextAnnotationsController } from '../src/client/features/context-annotations.js'
import { createChatFileChipsController } from '../src/client/features/chat-file-chips.js'
import { smCollectNodes } from '../src/client/features/sidebar-motion.js'
import { createWorkbenchEnhancer } from '../src/client/features/workbench-enhancer.js'
import { createPixelMascotsController } from '../src/client/features/pixel-mascots.js'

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
    'HTMLTextAreaElement', 'HTMLInputElement', 'HTMLCanvasElement', 'MutationObserver',
    'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent',
    'getComputedStyle', 'localStorage', 'navigator', 'requestAnimationFrame',
    'cancelAnimationFrame', 'URL', 'fetch',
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
    if (out && typeof out.then === 'function') return out.finally(restore)
    restore()
    return out
  } catch (err) {
    restore()
    throw err
  }
}

test('v1.2.12 followup (pure): schema/UI contracts, wallpaperFit contain stage rule, and i18n parity', () => {
  // 1. No non-boolean CONFIG_SCHEMA key may be bound to renderToggle() in studio-panel.js
  const studioSrc = fs.readFileSync(path.join(ROOT, 'src/client/studio-panel.js'), 'utf8')
  for (const [k, def] of Object.entries(CONFIG_SCHEMA)) {
    if (def.type !== 'boolean') {
      const re = new RegExp(`renderToggle\\([^\\n]*\\{\\s*${k}\\s*:`)
      assert.equal(re.test(studioSrc), false, `non-boolean config key "${k}" must not use renderToggle`)
    }
  }
  assert.match(studioSrc, /renderSegmented\(t\('lblChromeMatch'\)/)

  // 2. Bilingual parity for new chromeMatch segmented labels
  assert.ok(MESSAGES['zh-CN'].optChromeSidebar && MESSAGES['zh-CN'].optChromeCanvas)
  assert.ok(MESSAGES.en.optChromeSidebar && MESSAGES.en.optChromeCanvas)
  assert.deepEqual(Object.keys(MESSAGES['zh-CN']).sort(), Object.keys(MESSAGES.en).sort())

  // 3. Contain wallpaper fit overrides .op-wp-stage inset to 0 so edges are not cropped
  const wbCss = fs.readFileSync(path.join(ROOT, 'src/client/styles/workbench.css'), 'utf8')
  assert.match(wbCss, /html\[data-dsh-prism-wp-fit="contain"\]\s+#dsh-prism-wallpaper-layer\s+\.op-wp-stage\s*\{[^}]*inset:\s*0;[^}]*width:\s*100%;[^}]*height:\s*100%;/s)
  const stateSrc = fs.readFileSync(path.join(ROOT, 'src/client/state.js'), 'utf8')
  assert.ok(stateSrc.includes("'data-dsh-prism-wp-fit'"))

  // 4. workbench-enhancer excludes data-streaming="0" and data-chat-running="0"
  const wbEnhSrc = fs.readFileSync(path.join(ROOT, 'src/client/features/workbench-enhancer.js'), 'utf8')
  assert.match(wbEnhSrc, /:not\(\[data-streaming="0"\]\)/)
  assert.match(wbEnhSrc, /:not\(\[data-chat-running="0"\]\)/)
})

jsdomTest('v1.2.12 followup: chromeMatch segmented control switches cleanly between sidebar and canvas', () => {
  const dom = new JSDOM('<!doctype html><body data-ds-dark-theme></body>', { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    const store = createPrismStore()
    syncHtmlAttributes(store.get())
    assert.equal(store.get().chromeMatch, 'sidebar')
    assert.equal(dom.window.document.documentElement.getAttribute('data-dsh-prism-chrome'), 'sidebar')
    assert.equal(dom.window.document.documentElement.getAttribute('data-dsh-prism-wp-fit'), 'cover')

    const panel = createStudioPanel(store, { version: '1.2.12' })
    try {
      panel.open()
      const shadow = dom.window.document.getElementById('dsh-prism-studio-host').shadowRoot
      const segs = [...shadow.querySelectorAll('button')]
      const canvasBtn = segs.find((b) => /跟随主画布|Match canvas/i.test(b.textContent || ''))
      assert.ok(canvasBtn, 'chromeMatch segmented control must expose a canvas option')
      canvasBtn.click()
      assert.equal(store.get().chromeMatch, 'canvas')
      syncHtmlAttributes(store.get())
      assert.equal(dom.window.document.documentElement.getAttribute('data-dsh-prism-chrome'), 'canvas')

      store.update({ wallpaperFit: 'contain' })
      syncHtmlAttributes(store.get())
      assert.equal(dom.window.document.documentElement.getAttribute('data-dsh-prism-wp-fit'), 'contain')
      clearHtmlAttributes()
      assert.equal(dom.window.document.documentElement.hasAttribute('data-dsh-prism-wp-fit'), false)
    } finally {
      panel.dispose()
    }
  })
})

jsdomTest('v1.2.12 followup: wallpaper hydrateFromStorage ignores invalidated hydrateInFlight and unbinds on ext-wallpaper/reduced-motion', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://example.invalid/' })
  await withDomGlobals(dom.window, async () => {
    Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true })
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      getImageData: () => ({ data: new Uint8ClampedArray(64 * 36 * 4) }),
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    }, { get: (t, p) => (p in t ? t[p] : () => {}) })
    dom.window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,'

    // Part A: stale hydrateInFlight after clearMedia() must not starve re-enable hydration
    let resolveFirstFetch
    let fetchCalls = 0
    const fakeFetch = () => {
      fetchCalls += 1
      if (fetchCalls === 1) {
        return new Promise((res) => {
          resolveFirstFetch = () => res({
            ok: true,
            json: async () => ({ items: [{ url: '/api/dsh-obsidian-prism/wallpapers/a.png', kind: 'image', name: 'a.png' }] }),
          })
        })
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ items: [{ url: '/api/dsh-obsidian-prism/wallpapers/b.png', kind: 'image', name: 'b.png' }] }),
      })
    }
    globalThis.fetch = fakeFetch
    dom.window.fetch = fakeFetch

    const store = makeStore({ enabled: true, wallpaperEnabled: true, wallpaperBuiltin: 'none', wallpaperParallax: true, motionLevel: 'standard' })
    const wp = createWallpaperController(store)
    try {
      await new Promise((r) => setTimeout(r, 15))
      await wp.clearMedia()
      store.update({ wallpaperEnabled: true })
      await new Promise((r) => setTimeout(r, 25))
      resolveFirstFetch()
      await new Promise((r) => setTimeout(r, 25))
      assert.equal(fetchCalls, 2, 're-enabling after clearMedia must launch a fresh hydration instead of awaiting invalidated promise')
      assert.equal(wp.getMeta()?.name, 'b.png')
    } finally {
      wp.dispose()
    }

    // Part B: data-dsh-prism-ext-wallpaper="1" arriving after init unbinds pointermove and resets stage transform
    let pmAdd = 0
    let pmRem = 0
    const origAdd = dom.window.addEventListener.bind(dom.window)
    const origRem = dom.window.removeEventListener.bind(dom.window)
    dom.window.addEventListener = (t, fn, o) => { if (t === 'pointermove') pmAdd += 1; return origAdd(t, fn, o) }
    dom.window.removeEventListener = (t, fn, o) => { if (t === 'pointermove') pmRem += 1; return origRem(t, fn, o) }

    const store2 = makeStore({ enabled: true, wallpaperEnabled: true, wallpaperBuiltin: 'obsidian-caustics', wallpaperParallax: true, motionLevel: 'standard' })
    const wp2 = createWallpaperController(store2)
    try {
      assert.equal(pmAdd - pmRem, 1, 'pointermove should bind for active parallax')
      dom.window.document.documentElement.setAttribute('data-dsh-prism-ext-wallpaper', '1')
      await new Promise((r) => setTimeout(r, 30))
      assert.equal(pmAdd - pmRem, 0, 'pointermove must unbind immediately when external wallpaper takes over')
      assert.equal(dom.window.document.querySelector('.op-wp-stage')?.style?.transform || '', '')
    } finally {
      wp2.dispose()
    }
  })
})

jsdomTest('v1.2.12 followup: context-annotations closes /btw on first session switch and supports ctx.get("sidebarRight") / sessions.active', () => {
  const dom = new JSDOM('<!doctype html><body><div data-composer-card><textarea></textarea></div></body>', { url: 'https://example.invalid/' })
  withDomGlobals(dom.window, () => {
    let curSid = 'sess-A'
    const activeSubs = new Set()
    const cordisCtx = {
      get: (name) => {
        if (name === 'sessions') {
          return {
            active: {
              getSnapshot: () => curSid,
              subscribe: (fn) => { activeSubs.add(fn); return () => activeSubs.delete(fn) },
            },
          }
        }
        if (name === 'sidebarRight') {
          return { mounted: { getSnapshot: () => curSid } }
        }
        return undefined
      },
    }
    const store = makeStore({ enabled: true, contextTools: true })
    const ctrl = createContextAnnotationsController(store, cordisCtx)
    try {
      assert.equal(activeSubs.size, 1, 'should subscribe via ctx.get("sessions").active')
      ctrl.openBtwDrawer('Quote from A')
      assert.ok(dom.window.document.getElementById('dsh-prism-btw-drawer'))
      curSid = 'sess-B'
      for (const fn of activeSubs) fn()
      assert.equal(dom.window.document.getElementById('dsh-prism-btw-drawer'), null, '/btw drawer must close on first session switch')
    } finally {
      ctrl.dispose()
      assert.equal(activeSubs.size, 0, 'session subscriptions must clean up on dispose')
    }
  })
})

jsdomTest('v1.2.12 followup: chat-file-chips re-validates resolvedCache via stat and re-resolves moved files on first click', async () => {
  const dom = new JSDOM('<!doctype html><body><div data-chat-turn><div class="foo_markdown"><a href="file:///repo/src/app.ts">ref</a> <code id="chip">app.ts</code></div></div></body>', { url: 'https://example.invalid/' })
  await withDomGlobals(dom.window, async () => {
    let moved = false
    const opened = []
    const ctx = {
      get(name) {
        if (name === 'sidebarRight') return {
          mounted: { getSnapshot: () => 's1' },
          openResource(u) { opened.push(u); return true },
        }
        if (name === 'sessions') return {
          list: { getSnapshot: () => ({ byId: { s1: { cwd: '/repo' } } }) },
        }
        if (name === 'remote:workspaceFiles') return {
          async stat(_sid, loc) {
            const p = loc?.path || ''
            if (!moved && p === '/repo/src/app.ts') return { ok: true }
            if (moved && p === '/repo/lib/app.ts') return { ok: true }
            return { ok: false }
          },
          async search() {
            return { ok: true, value: { matches: [moved ? 'lib/app.ts' : 'src/app.ts'] } }
          },
        }
        return undefined
      },
    }
    const store = makeStore({ enabled: true, chatFileChips: true })
    const ctrl = createChatFileChipsController(store, { document: dom.window.document, ctx })
    try {
      const chip = dom.window.document.getElementById('chip')
      chip.click()
      await new Promise((r) => setTimeout(r, 30))
      assert.ok(String(opened[opened.length - 1] || '').includes('/repo/src/app.ts'))

      // Move file from src/app.ts -> lib/app.ts
      moved = true
      chip.click()
      await new Promise((r) => setTimeout(r, 30))
      assert.ok(String(opened[opened.length - 1] || '').includes('/repo/lib/app.ts'), 'moved file should evict stale cache and resolve to new path on first click')
    } finally {
      ctrl.dispose()
    }
  })
})

jsdomTest('v1.2.12 followup: sidebar-motion ignores hidden panes & right-open="0"; workbench-enhancer folds under data-streaming="0"; Tavern tracks live theme switches', async () => {
  // 1. sidebar-motion
  const domSm = new JSDOM(`<!doctype html><body>
    <div id="frame" class="_frame_1" style="grid-template-columns: 240px 1fr;">
      <div class="_sidebarCol_1"><div id="sbInner"></div></div>
      <div data-conversation-content hidden><div data-conversation-scroll><div id="hChat"></div></div><div data-composer-card></div></div>
      <div data-conversation-content><div data-conversation-scroll><div id="lChat"></div></div><div data-composer-card id="lComp"></div></div>
      <div data-sidebar-right-open="0"></div>
    </div>
  </body>`, { url: 'https://example.invalid/' })
  const frame = domSm.window.document.getElementById('frame')
  frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 800 })
  for (const [id, rect] of [
    ['sbInner', { left: 0, top: 0, width: 240, height: 800 }],
    ['hChat', { left: 0, top: 0, width: 0, height: 0 }],
    ['lChat', { left: 240, top: 0, width: 960, height: 700 }],
    ['lComp', { left: 240, top: 700, width: 960, height: 100 }],
  ]) {
    const el = domSm.window.document.getElementById(id)
    el.getBoundingClientRect = () => rect
    el.animate = () => ({ finished: Promise.resolve(), cancel() {} })
  }
  const collected = smCollectNodes(frame, domSm.window.document)
  assert.ok(collected && collected.nodes.includes(domSm.window.document.getElementById('lChat')))

  // 2. workbench-enhancer under data-streaming="0"
  const longCode = Array.from({ length: 56 }, (_, i) => `const x${i} = ${i}`).join('\n')
  const domWe = new JSDOM(`<!doctype html><body><div data-streaming="0"><div><pre>${longCode}</pre></div></div></body>`, { url: 'https://example.invalid/' })
  await withDomGlobals(domWe.window, async () => {
    const store = makeStore({ enabled: true, codeFold: true, streamFade: true })
    const ctrl = createWorkbenchEnhancer(store)
    try {
      await new Promise((r) => setTimeout(r, 320))
      assert.ok(domWe.window.document.querySelector('.op-code-fold-btn'), 'long code block under data-streaming="0" must receive fold button')
    } finally {
      ctrl.dispose()
    }
  })

  // 3. Starlight Tavern tracks live Dark <-> Light theme toggles
  const domTav = new JSDOM('<!doctype html><body data-ds-dark-theme><div data-composer-card><textarea></textarea></div></body>', { url: 'https://example.invalid/' })
  await withDomGlobals(domTav.window, async () => {
    const store = makeStore({ enabled: true, mascot: 'off' })
    const ctrl = createPixelMascotsController(store)
    try {
      assert.equal(ctrl.openTavern(), true)
      const overlay = domTav.window.document.querySelector('[data-ag-mascot-tavern-modal="1"]')
      assert.equal(overlay.getAttribute('data-light'), null)
      domTav.window.document.body.removeAttribute('data-ds-dark-theme')
      await new Promise((r) => setTimeout(r, 30))
      assert.equal(overlay.getAttribute('data-light'), '1', 'Tavern modal must update data-light when theme switches to light')
      domTav.window.document.body.setAttribute('data-ds-dark-theme', '')
      await new Promise((r) => setTimeout(r, 30))
      assert.equal(overlay.getAttribute('data-light'), null, 'Tavern modal must clear data-light when switching back to dark')
    } finally {
      ctrl.dispose()
    }
  })
})
