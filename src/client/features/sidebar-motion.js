/**
 * Sidebar FLIP Column Glide (`sidebar-motion.js`)
 *
 * Faithful community port of upstream RMvdesi/obsidian-prism
 * `src/runtime/sidebar-motion.js`:
 *   - Smoothly glides stable conversation columns, composer dock, session header,
 *     sidebar inner rail, and left turn minimap via Web Animations API FLIP
 *     (`translate: dx 0 -> 0 0`) when toggling DSH's left sidebar.
 *   - Prevents choppy per-frame text reflow while respecting `motionLevel === 'off'`,
 *     `prefers-reduced-motion`, `batterySaver`, narrow drawer overlays, expanded
 *     right sidebars, and open Overview cards.
 *   - Zero relational selectors, pure DOM, 100% lossless teardown on dispose.
 */

const SM_TOGGLE_SEL = '[data-sidebar-toggle], [data-sidebar-opener]'
const SM_ATTR = 'data-op-sidebar-motion'

export function smFindAppFrame(doc, triggerBtn = null) {
  if (!doc || typeof doc.querySelector !== 'function') return null
  if (triggerBtn && typeof triggerBtn.closest === 'function') {
    const ancestor = triggerBtn.closest('[class*="_frame"][style*="grid-template-columns"], [data-sidebar-collapsed]')
    if (ancestor) return ancestor
  }
  return doc.querySelector('[class*="_frame"][style*="grid-template-columns"]')
    || doc.querySelector('[data-sidebar-collapsed]')
    || null
}

export function smCollectNodes(frame, doc = null) {
  if (!frame || typeof frame.querySelector !== 'function') return null
  // Native layout handles drawer overlays, open right sidebars, and open Overview cards
  if (frame.hasAttribute?.('data-sidebar-drawer')) return null
  if (frame.hasAttribute?.('data-rightbar-fullscreen')) return null
  if (frame.hasAttribute?.('data-rightbar-collapsed') === false) {
    const rightOpenNodes = typeof frame.querySelectorAll === 'function'
      ? frame.querySelectorAll('[data-sidebar-right-open]:not([data-sidebar-right-open="false"]):not([data-sidebar-right-open="0"])')
      : []
    for (let i = 0; i < rightOpenNodes.length; i += 1) {
      const rn = rightOpenNodes[i]
      if (rn && !rn.hidden && !rn.closest?.('[hidden], [inert], [aria-hidden="true"]')) return null
    }
  }
  const rootDoc = doc || frame.ownerDocument || (typeof document !== 'undefined' ? document : null)
  if (rootDoc?.querySelector?.('#dsh-prism-overview-card[data-visible="1"]')) return null

  const sidebarCol = frame.querySelector('[class*="_sidebarCol"]')
  const sidebarInner = sidebarCol?.firstElementChild || sidebarCol
  const convCandidates = typeof frame.querySelectorAll === 'function'
    ? frame.querySelectorAll('[data-conversation-content]:not([data-conversation-variant="embedded"])')
    : []
  let conv = null
  for (let i = 0; i < convCandidates.length; i += 1) {
    const c = convCandidates[i]
    if (!c || c.hidden || c.style?.display === 'none' || c.style?.visibility === 'hidden') continue
    if (c.closest?.('[hidden], [inert], [aria-hidden="true"]')) continue
    if (!conv) conv = c
    if (typeof c.getBoundingClientRect === 'function') {
      const r = c.getBoundingClientRect()
      if (r && r.width > 0 && r.height > 0) { conv = c; break }
    }
  }
  if (!conv) conv = frame.querySelector('[data-conversation-content]:not([data-conversation-variant="embedded"]):not([hidden])')
  const scroller = conv?.querySelector?.('[data-conversation-scroll]') || frame.querySelector('[data-conversation-scroll]')
  const chatCol = scroller?.firstElementChild || null
  const composer = conv?.querySelector?.('[data-composer-card]') || frame.querySelector('[data-composer-card]')
  const headerCorner = frame.querySelector('[data-conversation-header-corner]')
  const headerBar = headerCorner?.parentElement || null
  const turnRail = conv?.querySelector?.('[data-op-turn-rail="1"]') || null

  const rawNodes = [sidebarInner, chatCol, composer, headerBar, turnRail]
  const nodes = []
  const seen = new Set()
  for (let i = 0; i < rawNodes.length; i += 1) {
    const n = rawNodes[i]
    if (!n || seen.has(n) || typeof n.getBoundingClientRect !== 'function' || typeof n.animate !== 'function') continue
    seen.add(n)
    nodes.push(n)
  }
  if (nodes.length < 2) return null

  const rects = nodes.map((n) => n.getBoundingClientRect())
  const frameRect = typeof frame.getBoundingClientRect === 'function' ? frame.getBoundingClientRect() : null
  if (frameRect && frameRect.width < 640) return null
  const mainRect = rects.find((_, idx) => nodes[idx] === chatCol || nodes[idx] === composer)
  if (mainRect && mainRect.width < 1) return null

  return { nodes, rects }
}

export function createSidebarMotionController(store, options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null)
  const win = options.window || (typeof window !== 'undefined' ? window : globalThis)
  if (!doc || !win || typeof win.addEventListener !== 'function') {
    return { cancel() {}, dispose() {}, getDebugState: () => ({ destroyed: false, active: false }) }
  }

  let destroyed = false
  let generation = 0
  let activeFrame = null
  let animations = []

  const cancel = () => {
    generation += 1
    for (let i = 0; i < animations.length; i += 1) {
      try { animations[i].cancel() } catch { /* ignore */ }
    }
    animations = []
    if (activeFrame) {
      try { activeFrame.removeAttribute(SM_ATTR) } catch { /* ignore */ }
      activeFrame = null
    }
  }

  const isMotionBlocked = () => {
    const cfg = store?.get?.()
    if (!cfg || cfg.enabled === false || cfg.springMotion === false || cfg.motionLevel === 'off') return true
    const rootEl = doc.documentElement
    if (rootEl?.getAttribute?.('data-dsh-prism-battery-saver') === '1') return true
    try {
      if (win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return true
    } catch { /* ignore */ }
    return false
  }

  const onClick = (ev) => {
    if (destroyed || doc.hidden) return
    const btn = ev?.target?.closest?.(SM_TOGGLE_SEL)
    if (!btn) {
      if (activeFrame) cancel()
      return
    }
    if (ev.defaultPrevented || ev.button > 0 || isMotionBlocked()) {
      cancel()
      return
    }
    const frame = smFindAppFrame(doc, btn)
    if (!frame) {
      cancel()
      return
    }
    let state = null
    try { state = smCollectNodes(frame, doc) } catch { state = null }
    if (!state) {
      cancel()
      return
    }

    cancel()
    activeFrame = frame
    try { frame.setAttribute(SM_ATTR, '1') } catch { /* ignore */ }
    const token = generation
    const finish = () => { if (token === generation) cancel() }
    const cfg = store?.get?.() || {}
    const duration = cfg.motionLevel === 'subtle' ? 180 : 260

    // React's discrete click commit flushes before the second microtask, prior to paint.
    Promise.resolve().then(() => Promise.resolve()).then(() => {
      if (token !== generation || destroyed || isMotionBlocked()) {
        if (token === generation) cancel()
        return
      }
      if (!frame.isConnected || state.nodes.some((n) => n.isConnected === false)) {
        cancel()
        return
      }
      try {
        const after = state.nodes.map((n) => n.getBoundingClientRect())
        for (let i = 0; i < state.nodes.length; i += 1) {
          const dx = state.rects[i].left - after[i].left
          if (Math.abs(dx) > 0.5 && Math.abs(dx) < 600) {
            const anim = state.nodes[i].animate(
              [{ translate: `${dx.toFixed(1)}px 0` }, { translate: '0 0' }],
              { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
            )
            if (anim) animations.push(anim)
          }
        }
        if (animations.length === 0) {
          finish()
          return
        }
        Promise.all(animations.map((a) => a.finished)).then(finish, finish)
      } catch {
        finish()
      }
    })
  }

  const onPointerDown = (ev) => {
    if (activeFrame && ev?.target?.closest?.('[data-sash-handle], [class*="resizeHandle"], [class*="sash"]')) {
      cancel()
    }
  }

  const onVisOrResize = () => {
    if (activeFrame) cancel()
  }

  win.addEventListener('click', onClick, true)
  win.addEventListener('pointerdown', onPointerDown, true)
  win.addEventListener('resize', onVisOrResize, true)
  doc.addEventListener?.('visibilitychange', onVisOrResize, true)

  const unsub = store?.subscribe?.(() => {
    if (activeFrame && isMotionBlocked()) cancel()
  })

  return {
    cancel,
    dispose() {
      if (destroyed) return
      destroyed = true
      cancel()
      win.removeEventListener('click', onClick, true)
      win.removeEventListener('pointerdown', onPointerDown, true)
      win.removeEventListener('resize', onVisOrResize, true)
      doc.removeEventListener?.('visibilitychange', onVisOrResize, true)
      try { unsub?.() } catch { /* ignore */ }
    },
    getDebugState: () => ({ destroyed, active: Boolean(activeFrame), animationCount: animations.length }),
  }
}
