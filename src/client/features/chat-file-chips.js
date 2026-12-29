/**
 * Chat Inline File Chips, Inline-Code Filename Pills & GitHub Reference Chips (`chat-file-chips.js`)
 *
 * Brings 1:1 Antigravity + upstream Obsidian Prism optical reference chips to DSH chat markdown:
 *   1. Native DSH file links & mentions (`button[class*="_fileLink"]`, `button[class*="_fileMention"]`, `a[href^="file:"]`)
 *      -> Smoked-glass capsule with colored language badge (`JS`, `TS`, `CSS`, `MD`, `PY`, `RS`, `GO`, etc.)
 *         while preserving DSH's native click-to-open-sidebar handler.
 *   2. Unambiguous inline-code filenames (`<code>reading-nav.js</code>`, `<code>src/client/main.js#L12</code>`)
 *      -> Matching colored language-badge capsules WITH 1-click right-sidebar Document Preview
 *         (3-tier workspace file resolution: session DOM/openTabs -> DSH `remote.workspaceFiles.stat` /
 *         `remote.fileReferences.list` -> session `cwd` fallback, with selection-drag guard and sensitive-path shield).
 *   3. GitHub PR / Issue / Comment / Release / Commit / Repo links (`a[href*="github.com/"]`)
 *      -> Smoked-glass GitHub reference capsules with crisp PR-branch / GitHub-mark / Tag / Commit icons.
 *
 * Architecture guarantees:
 *   - Pure `data-op-*` attribute decoration + CSS `::before` rendering (ZERO child DOM node insertions inside
 *     React-owned `<button>`, `<a>`, or `<code>` elements).
 *   - 100% safe during 60fps React streaming reconciliation and 100% invisible to `Selection` / `Ctrl+C` copy.
 *   - On-demand `MutationObserver` + delegated listeners (disconnected when disabled) and 100% lossless teardown.
 */
import { createTranslator } from '../../shared/i18n.js'
import { prismOwnsNode, prismSessionId } from './reading-nav.js'
import { nativeTabPath } from './native-artifacts.js'

const CFC_FILE_ATTR = 'data-op-file-chip'
const CFC_GH_ATTR = 'data-op-gh-chip'
const CFC_LANG_ATTR = 'data-op-lang'
const CFC_TONE_ATTR = 'data-op-tone'
const CFC_CLICK_ATTR = 'data-op-chip-clickable'
const CFC_WRAP_ATTR = 'data-op-chip-wrapper'
const CFC_TAB_ATTR = 'data-op-chip-tabindex'
const CFC_BUSY_ATTR = 'data-op-chip-opening'
const CFC_MISS_ATTR = 'data-op-chip-missing'
const CFC_AUTOTITLE_ATTR = 'data-op-chip-autotitle'
const CFC_ORIG_PATH_ATTR = 'data-op-chip-orig-path'

const CFC_MARKDOWN_SEL = '[class*="_markdown"], [data-message-bubble], [data-chat-turn], .ag-prism-thought-body'
const CFC_EXCLUDED_ANCESTOR_SEL = '[data-composer-card], [data-composer-input], pre, [data-op-mp-root="1"], #dsh-prism-overview-card, #dsh-prism-pulse-popover, #dsh-prism-home-dashboard, [data-ref-chip="browser-tab"]'
const CFC_SESSION_OWNER_SEL = '[data-session-id], [data-op-session-id], [data-conversation-session], [data-composer-session]'

const FILE_ADDRESS_PREFIX = 'dsh-resource://file/'
const CFC_MAX_PATH_LEN = 1024
const CFC_REMOTE_TIMEOUT_MS = 1500
const CFC_CACHE_LIMIT = 128

const CFC_SENSITIVE_PATH_RE = /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|id_(?:rsa|ed25519|dsa|ecdsa)(?:\.pub)?|credentials(?:\.json)?|secrets?(?:\.(?:json|ya?ml|toml|env))?|\.npmrc|\.netrc|\.pypirc|state\.vscdb(?:-wal|-shm)?)(?:$|[\\/])|\.(?:pem|key|p12|pfx|jks|keystore)$|(?:^|[\\/])\.(?:ssh|aws|kube|gnupg)(?:[\\/]|$)|[\\/]conversations[\\/][^\\/]+\.db(?:-wal|-shm)?$/i

const EXT_BADGE_MAP = Object.freeze({
  js: Object.freeze({ badge: 'JS', tone: 'js' }),
  mjs: Object.freeze({ badge: 'JS', tone: 'js' }),
  cjs: Object.freeze({ badge: 'JS', tone: 'js' }),
  jsx: Object.freeze({ badge: 'JSX', tone: 'react' }),
  ts: Object.freeze({ badge: 'TS', tone: 'ts' }),
  mts: Object.freeze({ badge: 'TS', tone: 'ts' }),
  cts: Object.freeze({ badge: 'TS', tone: 'ts' }),
  tsx: Object.freeze({ badge: 'TSX', tone: 'ts' }),
  css: Object.freeze({ badge: 'CSS', tone: 'css' }),
  scss: Object.freeze({ badge: 'SCSS', tone: 'css' }),
  sass: Object.freeze({ badge: 'SASS', tone: 'css' }),
  less: Object.freeze({ badge: 'LESS', tone: 'css' }),
  html: Object.freeze({ badge: 'HTML', tone: 'html' }),
  htm: Object.freeze({ badge: 'HTML', tone: 'html' }),
  vue: Object.freeze({ badge: 'VUE', tone: 'vue' }),
  svelte: Object.freeze({ badge: 'SV', tone: 'html' }),
  astro: Object.freeze({ badge: 'AST', tone: 'html' }),
  json: Object.freeze({ badge: 'JSON', tone: 'json' }),
  jsonc: Object.freeze({ badge: 'JSON', tone: 'json' }),
  json5: Object.freeze({ badge: 'JSON', tone: 'json' }),
  md: Object.freeze({ badge: 'MD', tone: 'md' }),
  mdx: Object.freeze({ badge: 'MDX', tone: 'md' }),
  markdown: Object.freeze({ badge: 'MD', tone: 'md' }),
  yml: Object.freeze({ badge: 'YML', tone: 'yml' }),
  yaml: Object.freeze({ badge: 'YML', tone: 'yml' }),
  toml: Object.freeze({ badge: 'TOML', tone: 'cfg' }),
  ini: Object.freeze({ badge: 'INI', tone: 'cfg' }),
  conf: Object.freeze({ badge: 'CFG', tone: 'cfg' }),
  cfg: Object.freeze({ badge: 'CFG', tone: 'cfg' }),
  env: Object.freeze({ badge: 'ENV', tone: 'cfg' }),
  lock: Object.freeze({ badge: 'LOCK', tone: 'cfg' }),
  py: Object.freeze({ badge: 'PY', tone: 'py' }),
  pyi: Object.freeze({ badge: 'PY', tone: 'py' }),
  pyw: Object.freeze({ badge: 'PY', tone: 'py' }),
  ipynb: Object.freeze({ badge: 'NB', tone: 'py' }),
  rs: Object.freeze({ badge: 'RS', tone: 'rs' }),
  go: Object.freeze({ badge: 'GO', tone: 'go' }),
  mod: Object.freeze({ badge: 'GO', tone: 'go' }),
  sh: Object.freeze({ badge: 'SH', tone: 'sh' }),
  bash: Object.freeze({ badge: 'SH', tone: 'sh' }),
  zsh: Object.freeze({ badge: 'SH', tone: 'sh' }),
  fish: Object.freeze({ badge: 'SH', tone: 'sh' }),
  ps1: Object.freeze({ badge: 'PS', tone: 'ts' }),
  psm1: Object.freeze({ badge: 'PS', tone: 'ts' }),
  bat: Object.freeze({ badge: 'BAT', tone: 'sh' }),
  cmd: Object.freeze({ badge: 'CMD', tone: 'sh' }),
  sql: Object.freeze({ badge: 'SQL', tone: 'sql' }),
  sqlite: Object.freeze({ badge: 'SQL', tone: 'sql' }),
  java: Object.freeze({ badge: 'JAVA', tone: 'java' }),
  kt: Object.freeze({ badge: 'KT', tone: 'css' }),
  kts: Object.freeze({ badge: 'KT', tone: 'css' }),
  c: Object.freeze({ badge: 'C', tone: 'cpp' }),
  h: Object.freeze({ badge: 'H', tone: 'cpp' }),
  cpp: Object.freeze({ badge: 'C++', tone: 'cpp' }),
  hpp: Object.freeze({ badge: 'C++', tone: 'cpp' }),
  cc: Object.freeze({ badge: 'C++', tone: 'cpp' }),
  cxx: Object.freeze({ badge: 'C++', tone: 'cpp' }),
  cs: Object.freeze({ badge: 'C#', tone: 'css' }),
  rb: Object.freeze({ badge: 'RB', tone: 'java' }),
  php: Object.freeze({ badge: 'PHP', tone: 'css' }),
  swift: Object.freeze({ badge: 'SW', tone: 'rs' }),
  lua: Object.freeze({ badge: 'LUA', tone: 'ts' }),
  xml: Object.freeze({ badge: 'XML', tone: 'cfg' }),
  plist: Object.freeze({ badge: 'XML', tone: 'cfg' }),
  svg: Object.freeze({ badge: 'SVG', tone: 'yml' }),
  png: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  jpg: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  jpeg: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  webp: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  gif: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  ico: Object.freeze({ badge: 'IMG', tone: 'yml' }),
  pdf: Object.freeze({ badge: 'PDF', tone: 'java' }),
  csv: Object.freeze({ badge: 'CSV', tone: 'sh' }),
  tsv: Object.freeze({ badge: 'TSV', tone: 'sh' }),
  txt: Object.freeze({ badge: 'TXT', tone: 'cfg' }),
  log: Object.freeze({ badge: 'LOG', tone: 'cfg' }),
  diff: Object.freeze({ badge: 'DIFF', tone: 'sh' }),
  patch: Object.freeze({ badge: 'DIFF', tone: 'sh' }),
  proto: Object.freeze({ badge: 'PB', tone: 'cfg' }),
  graphql: Object.freeze({ badge: 'GQL', tone: 'yml' }),
  gql: Object.freeze({ badge: 'GQL', tone: 'yml' }),
  prisma: Object.freeze({ badge: 'PRM', tone: 'go' }),
  wasm: Object.freeze({ badge: 'WASM', tone: 'css' }),
  tgz: Object.freeze({ badge: 'PKG', tone: 'json' }),
  gz: Object.freeze({ badge: 'PKG', tone: 'json' }),
  zip: Object.freeze({ badge: 'ZIP', tone: 'json' }),
  asar: Object.freeze({ badge: 'ASAR', tone: 'cfg' }),
})

const EXACT_BASENAME_MAP = Object.freeze({
  dockerfile: Object.freeze({ badge: 'DKR', tone: 'go' }),
  makefile: Object.freeze({ badge: 'MK', tone: 'cfg' }),
  'cmakelists.txt': Object.freeze({ badge: 'CMK', tone: 'cfg' }),
  license: Object.freeze({ badge: 'LIC', tone: 'cfg' }),
  notice: Object.freeze({ badge: 'DOC', tone: 'cfg' }),
  '.gitignore': Object.freeze({ badge: 'GIT', tone: 'rs' }),
  '.gitattributes': Object.freeze({ badge: 'GIT', tone: 'rs' }),
  '.npmrc': Object.freeze({ badge: 'NPM', tone: 'java' }),
  '.editorconfig': Object.freeze({ badge: 'CFG', tone: 'cfg' }),
  '.env': Object.freeze({ badge: 'ENV', tone: 'cfg' }),
})

// Brand / library names ending in `.js` or `.css` that are prose terms, NOT filenames
const BRAND_NAME_SET = new Set([
  'node.js', 'next.js', 'nuxt.js', 'vue.js', 'react.js', 'electron.js', 'bun.js', 'deno.js',
  'three.js', 'chart.js', 'd3.js', 'p5.js', 'prism.js', 'highlight.js', 'hljs.js', 'pdf.js',
  'hls.js', 'zone.js', 'express.js', 'nest.js', 'solid.js', 'alpine.js', 'anime.js',
  'ember.js', 'backbone.js', 'babylon.js', 'pixi.js', 'matter.js', 'paper.js', 'fabric.js',
  'normalize.css', 'tailwind.css', 'animate.css',
  'console.log', 'math.log', 'git.log', 'git.diff',
])

// Extensions that could collide with bare `obj.prop` identifiers when there is no path separator
const AMBIGUOUS_BARE_EXTS = new Set(['c', 'h', 'go', 'py', 'sh', 'cmd', 'mod', 'lock', 'html', 'xml', 'txt', 'json', 'env'])

// Well-known bare config filenames allowed even when their extension is in AMBIGUOUS_BARE_EXTS
const KNOWN_BARE_FILENAMES = new Set([
  'package.json', 'package-lock.json', 'tsconfig.json', 'jsconfig.json', 'skin.json',
  'manifest.json', 'composer.json', 'deno.json', 'biome.json', 'vercel.json', 'turbo.json',
  'workflow.json', 'settings.json', 'launch.json', 'tasks.json',
  'index.html', 'app.html', 'template.html',
  'go.mod', 'cargo.lock', 'bun.lock', 'flake.lock',
  'robots.txt', 'requirements.txt', 'cmakelists.txt', 'third_party_notices.txt',
  '.env',
])

/**
 * Parse a raw file token / `file://` URL into `{ path, line }`, preserving
 * POSIX leading `/` (`file:///Users/...` -> `/Users/...`) and Windows drives
 * (`file:///C:/...` -> `C:/...`), and extracting `#L12`, `#L12-L34`, or `:12:5`.
 */
export function parseChipFileTarget(raw) {
  let s = String(raw || '').trim()
  if (!s) return { path: '', line: undefined }

  if (/^file:\/\//i.test(s)) {
    let rest = s.slice(7)
    if (/^localhost\//i.test(rest)) rest = rest.slice(9)
    try {
      rest = decodeURIComponent(rest)
    } catch { /* keep undecoded */ }
    if (/^\/[A-Za-z]:[\\/]/.test(rest)) {
      s = rest.slice(1)
    } else if (!rest.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(rest)) {
      s = '/' + rest
    } else {
      s = rest
    }
  } else if (/^file:(?=[A-Za-z]:[\\/]|\/)/i.test(s)) {
    s = s.slice(5)
    try {
      s = decodeURIComponent(s)
    } catch { /* keep undecoded */ }
  }

  let line
  const hashLineMatch = /#L?(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/i.exec(s)
  if (hashLineMatch) {
    const parsed = Number(hashLineMatch[1])
    if (Number.isInteger(parsed) && parsed >= 1) line = parsed
    s = s.slice(0, hashLineMatch.index)
  } else {
    const hashIdx = s.indexOf('#')
    if (hashIdx !== -1) s = s.slice(0, hashIdx)
  }

  const qIdx = s.indexOf('?')
  if (qIdx !== -1) s = s.slice(0, qIdx)

  // Extract trailing `:line` or `:line:col` while preserving Windows `C:\...` drive prefix
  const colonMatch = /^([a-zA-Z]:[\\/][^:]+|[^:]+):(\d+)(?::\d+)?$/.exec(s)
  if (colonMatch) {
    s = colonMatch[1]
    if (line === undefined) {
      const parsed = Number(colonMatch[2])
      if (Number.isInteger(parsed) && parsed >= 1) line = parsed
    }
  }

  return { path: s.trim(), line }
}

function stripFileAnchorAndLine(raw) {
  return parseChipFileTarget(raw).path
}

export function isAbsoluteWorkspacePath(filePath) {
  const s = String(filePath || '')
  return s.startsWith('/') || /^[A-Za-z]:[\\/]/.test(s)
}

/**
 * Security gate: rejects traversal (`..`), UNC/network shares, control chars,
 * non-file URL schemes, directories, and sensitive credential/key/database files.
 */
export function isSafeChipPath(rawPath) {
  const p = stripFileAnchorAndLine(rawPath)
  if (!p || p.length > CFC_MAX_PATH_LEN) return false
  if (/[\u0000-\u001f\u007f]/.test(p)) return false
  if (/^(?:https?|mailto|javascript|data|blob|dsh-resource|sidebar|about):/i.test(p)) return false
  if (/^(?:\\\\|\/\/)/.test(p)) return false
  if (p.endsWith('/') || p.endsWith('\\')) return false
  const segments = p.split(/[\\/]/)
  for (let i = 0; i < segments.length; i += 1) {
    if (segments[i] === '..') return false
  }
  if (CFC_SENSITIVE_PATH_RE.test(p)) return false
  return true
}

/**
 * Expand `~/...` or `~\...` against a known user home directory.
 */
export function expandChipHomePath(filePath, homeDir) {
  const raw = String(filePath || '').trim()
  const home = String(homeDir || '').trim()
  if (!home || !/^~(?:[\\/]|$)/.test(raw)) return raw
  const tail = raw.slice(1).replace(/^[\\/]+/, '')
  if (!tail) return home.replace(/[\\/]+$/, '')
  const sep = /^[A-Za-z]:[\\/]/.test(home) && home.includes('\\') ? '\\' : '/'
  const normalizedTail = sep === '\\' ? tail.replace(/\//g, '\\') : tail.replace(/\\/g, '/')
  return `${home.replace(/[\\/]+$/, '')}${sep}${normalizedTail}`
}

function inferHomeDirFromPath(samplePath) {
  const s = String(samplePath || '').trim()
  if (!s) return ''
  const winMatch = /^([A-Za-z]:[\\/]Users[\\/][^\\/]+)(?:[\\/]|$)/i.exec(s)
  if (winMatch) return winMatch[1]
  const macMatch = /^(\/Users\/[^/]+)(?:\/|$)/.exec(s)
  if (macMatch) return macMatch[1]
  const linuxMatch = /^(\/home\/[^/]+)(?:\/|$)/.exec(s)
  if (linuxMatch) return linuxMatch[1]
  return ''
}

/**
 * Resolve a relative or bare path against a session working directory `cwd`,
 * matching DSH 0.4.0's `resolveWorkspacePath` separator semantics.
 */
export function resolveChipWorkspacePath(cwd, filePath, homeDir = '') {
  const expanded = expandChipHomePath(filePath, homeDir || inferHomeDirFromPath(cwd))
  const raw = String(expanded || '').trim()
  if (!raw) return ''
  if (isAbsoluteWorkspacePath(raw)) return raw
  const cleanRel = raw.replace(/^(?:\.?[\\/])+/, '')
  const base = String(cwd || '').trim()
  if (!base) return cleanRel
  const sep = /^[A-Za-z]:[\\/]/.test(base) && base.includes('\\') ? '\\' : '/'
  const normalizedRel = sep === '\\' ? cleanRel.replace(/\//g, '\\') : cleanRel.replace(/\\/g, '/')
  return `${base.replace(/[\\/]+$/, '')}${sep}${normalizedRel}`
}

function encodeFileSegment(segment) {
  return encodeURIComponent(segment).replace(/%3A/gi, ':')
}

function encodeFilePath(filePath) {
  return filePath.split('/').map(encodeFileSegment).join('/')
}

/**
 * Construct a DSH 0.4.0 `dsh-resource://file/session/<sessionId>/<path>` URI
 * byte-for-byte compatible with `@deepseek-ai/dsh-client-ui-sidebar-documentpreview`.
 */
export function buildSessionFileAddress(sessionId, filePath, hostId) {
  const sid = String(sessionId ?? '').trim()
  const raw = String(filePath ?? '').trim()
  if (!sid || !raw) return ''
  const normalized = raw.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  if (!normalized) return ''
  const query = typeof hostId === 'string' && hostId.length > 0
    ? `?host=${encodeURIComponent(hostId)}`
    : ''
  return `${FILE_ADDRESS_PREFIX}session/${encodeFileSegment(sid)}/${encodeFilePath(normalized)}${query}`
}

const CFC_GENERATED_DIR_RE = /(?:^|\/)(?:dist|build|out|coverage|node_modules|\.next|\.nuxt|\.output|\.cache|target|tmp|temp)(?:\/|$)/i

/**
 * Rank candidate workspace file paths (`[{ path, kind }]` or string paths) against
 * a queried relative/bare filename (`reading-nav.js` or `features/reading-nav.js`).
 * Prefers exact path match -> primary source directories over `dist/`/`build/`/`node_modules/` -> shallower depth.
 */
export function pickBestWorkspaceFileMatch(candidates, rawQueryPath) {
  const queryNorm = String(rawQueryPath || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '')
  if (!queryNorm || !Array.isArray(candidates) || candidates.length === 0) return ''
  const queryLower = queryNorm.toLowerCase()
  const suffixLower = '/' + queryLower

  let bestPath = ''
  let bestExact = -1
  let bestSourceRank = -1
  let bestDepth = Infinity
  let bestLen = Infinity

  for (let i = 0; i < candidates.length; i += 1) {
    const entry = candidates[i]
    if (!entry) continue
    if (typeof entry === 'object' && (entry.kind === 'directory' || entry.type === 'directory')) continue
    const rawCand = typeof entry === 'string' ? entry : String(entry.path || '')
    const candPath = stripFileAnchorAndLine(rawCand)
    if (!candPath || !isSafeChipPath(candPath)) continue
    const candNorm = candPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
    const candLower = candNorm.toLowerCase()
    const isExact = candLower === queryLower ? 1 : 0
    if (!isExact && !candLower.endsWith(suffixLower)) continue
    const sourceRank = CFC_GENERATED_DIR_RE.test(candNorm) ? 0 : 1
    const depth = candNorm.split('/').length
    const len = candNorm.length
    if (
      isExact > bestExact
      || (isExact === bestExact && sourceRank > bestSourceRank)
      || (isExact === bestExact && sourceRank === bestSourceRank && depth < bestDepth)
      || (isExact === bestExact && sourceRank === bestSourceRank && depth === bestDepth && len < bestLen)
    ) {
      bestPath = candPath
      bestExact = isExact
      bestSourceRank = sourceRank
      bestDepth = depth
      bestLen = len
    }
  }
  return bestPath
}

/**
 * Resolve `{ badge, tone }` from a file path or filename (used for explicit file links/mentions).
 */
export function resolveFileLanguageBadge(rawPath) {
  const cleaned = stripFileAnchorAndLine(rawPath)
  if (!cleaned) return null
  const normalized = cleaned.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!normalized) return null
  const base = (normalized.split('/').pop() || '').trim()
  if (!base) return null
  const lowerBase = base.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(EXACT_BASENAME_MAP, lowerBase)) {
    return EXACT_BASENAME_MAP[lowerBase]
  }
  if (lowerBase.startsWith('.env.')) {
    return EXT_BADGE_MAP.env
  }
  const dotIdx = lowerBase.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === lowerBase.length - 1) return null
  const ext = lowerBase.slice(dotIdx + 1)
  return Object.prototype.hasOwnProperty.call(EXT_BADGE_MAP, ext) ? EXT_BADGE_MAP[ext] : null
}

/**
 * Conservative classifier for plain inline `<code>...</code>` spans so real filenames
 * (`reading-nav.js`, `audit-regressions.test.mjs`, `src/client/main.js`, `package.json`)
 * become colored language chips while code expressions (`res.json()`, `a.value`, `Node.js`,
 * `v1.2.8`, `prismSessionId`) remain regular inline code pills.
 */
export function classifyInlineCodeFilename(rawText) {
  if (typeof rawText !== 'string') return null
  const trimmed = rawText.trim()
  if (trimmed.length < 3 || trimmed.length > 160) return null
  if (/\s/.test(trimmed)) return null
  if (/[()[\]{}=;,<>"'`$|&*?]/.test(trimmed)) return null
  if (/^(?:https?:|mailto:|sidebar:|dsh-resource:|--|data-)/i.test(trimmed)) return null
  if (/^v?\d+\.\d+(?:\.\d+)?(?:[-+][a-z0-9.-]+)?$/i.test(trimmed)) return null

  const cleaned = stripFileAnchorAndLine(trimmed)
  if (!cleaned || cleaned.endsWith('/') || cleaned.endsWith('\\')) return null
  const lowerCleaned = cleaned.toLowerCase()
  if (BRAND_NAME_SET.has(lowerCleaned)) return null

  const hasSlash = cleaned.includes('/') || cleaned.includes('\\')
  // Reject bare domain-like tokens (`github.com`, `api.deepseek.com`, `npmjs.com`)
  if (!hasSlash && /\.(?:com|org|net|io|dev|ai|app|cn|edu|gov)$/i.test(lowerCleaned)) return null

  const base = (cleaned.replace(/\\/g, '/').split('/').pop() || '').trim()
  if (!base) return null
  const lowerBase = base.toLowerCase()

  if (Object.prototype.hasOwnProperty.call(EXACT_BASENAME_MAP, lowerBase)) {
    if (!hasSlash && (lowerBase === 'license' || lowerBase === 'notice') && base !== base.toUpperCase()) {
      return null
    }
    return EXACT_BASENAME_MAP[lowerBase]
  }
  if (lowerBase.startsWith('.env.') && lowerBase.length > 5) {
    return EXT_BADGE_MAP.env
  }

  const dotIdx = lowerBase.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === lowerBase.length - 1) return null
  const stem = lowerBase.slice(0, dotIdx)
  const ext = lowerBase.slice(dotIdx + 1)
  if (!Object.prototype.hasOwnProperty.call(EXT_BADGE_MAP, ext)) return null

  if (!hasSlash) {
    if (BRAND_NAME_SET.has(lowerBase)) return null
    if (AMBIGUOUS_BARE_EXTS.has(ext) && !KNOWN_BARE_FILENAMES.has(lowerBase)) {
      return null
    }
    if (!/^[a-z0-9_@][a-z0-9_.-]*$/i.test(stem)) return null
  }

  return EXT_BADGE_MAP[ext]
}

/**
 * Classify a GitHub anchor URL (`https://github.com/<owner>/<repo>/...`) into an
 * Antigravity-style reference chip kind (or file badge for `/blob/` links with filename labels).
 */
export function classifyGithubLink(rawHref, labelText = '') {
  if (typeof rawHref !== 'string' || !rawHref) return null
  const trimmedLabel = String(labelText || '').trim()
  if (!trimmedLabel || trimmedLabel.length > 96) return null

  let parsed = null
  try {
    parsed = new URL(rawHref, 'https://example.invalid')
  } catch {
    return null
  }
  const host = String(parsed.hostname || '').toLowerCase()
  if (host !== 'github.com' && host !== 'www.github.com') return null

  const parts = parsed.pathname.split('/').filter(Boolean)
  if (parts.length < 2) return null
  const [owner, repo, section, id] = parts
  if (!owner || !repo) return null
  const reservedOwners = new Set(['settings', 'orgs', 'organizations', 'apps', 'marketplace', 'features', 'pricing', 'login', 'signup', 'about', 'topics', 'trending', 'search', 'notifications'])
  if (reservedOwners.has(owner.toLowerCase())) return null

  const hash = String(parsed.hash || '').toLowerCase()
  const isCommentHash = hash.startsWith('#issuecomment-')
    || hash.startsWith('#discussion_r')
    || hash.startsWith('#pullrequestreview-')
    || hash.startsWith('#commitcomment-')

  if (section === 'pull' && id && /^\d+$/.test(id)) {
    return { kind: isCommentHash ? 'pr-comment' : 'pr', number: id }
  }
  if (section === 'issues' && id && /^\d+$/.test(id)) {
    return { kind: isCommentHash ? 'issue-comment' : 'issue', number: id }
  }
  if (section === 'releases') {
    return { kind: 'release', tag: parts[3] === 'tag' ? (parts[4] || '') : '' }
  }
  if (section === 'commit' && id && /^[0-9a-f]{7,40}$/i.test(id)) {
    return { kind: 'commit', sha: id.slice(0, 7) }
  }
  if ((section === 'blob' || section === 'tree') && parts.length >= 4) {
    const labelFileBadge = classifyInlineCodeFilename(trimmedLabel)
    if (labelFileBadge) {
      return { kind: 'blob-file', fileBadge: labelFileBadge }
    }
    return { kind: 'github' }
  }
  if (parts.length === 2) {
    return { kind: 'repo', repo: `${owner}/${repo}` }
  }
  return { kind: 'github' }
}

function cfcSetAttr(el, name, val) {
  if (el.getAttribute(name) !== val) el.setAttribute(name, val)
}

function cfcClearClickableAttrs(el) {
  if (!el || typeof el.removeAttribute !== 'function') return
  el.removeAttribute(CFC_CLICK_ATTR)
  el.removeAttribute(CFC_BUSY_ATTR)
  el.removeAttribute(CFC_MISS_ATTR)
  if (el.getAttribute(CFC_AUTOTITLE_ATTR) === '1') {
    el.removeAttribute(CFC_AUTOTITLE_ATTR)
    el.removeAttribute('title')
  }
  if (el.getAttribute(CFC_TAB_ATTR) === '1') {
    el.removeAttribute(CFC_TAB_ATTR)
    el.removeAttribute('tabindex')
    el.removeAttribute('role')
  }
}

function cfcApplyClickableAttrs(el, makeKeyboardFocusable) {
  cfcSetAttr(el, CFC_CLICK_ATTR, '1')
  if (makeKeyboardFocusable && !el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '0')
    el.setAttribute('role', 'button')
    el.setAttribute(CFC_TAB_ATTR, '1')
  }
}

function cfcRemoveChipAttrs(el) {
  if (!el || typeof el.removeAttribute !== 'function') return
  el.removeAttribute(CFC_FILE_ATTR)
  el.removeAttribute(CFC_GH_ATTR)
  el.removeAttribute(CFC_LANG_ATTR)
  el.removeAttribute(CFC_TONE_ATTR)
  el.removeAttribute(CFC_WRAP_ATTR)
  el.removeAttribute(CFC_ORIG_PATH_ATTR)
  cfcClearClickableAttrs(el)
}

export function decorateChatMarkdownChips(root, options = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0
  const clickable = Boolean(options.clickable)
  let count = 0

  // 1. Native DSH file links & workspace file mentions
  const fileBtns = root.querySelectorAll(
    'button[class*="_fileLink"], button[class*="_fileMention"], a[href^="file:"]'
  )
  for (let i = 0; i < fileBtns.length; i += 1) {
    const el = fileBtns[i]
    if (!el || el.closest?.(CFC_EXCLUDED_ANCESTOR_SEL)) continue
    // Preserve non-file ReferenceChips (`@session`, `@folder`, `/skill`, `/command`, `browser-tab`)
    const refChipKind = el.getAttribute?.('data-ref-chip')
    if (refChipKind && refChipKind !== 'file') continue
    if (!el.closest?.(CFC_MARKDOWN_SEL)) continue
    const isLinkWithHref = String(el.tagName || '').toUpperCase() === 'A' || Boolean(el.getAttribute('href'))
    const safeTitle = el.getAttribute(CFC_AUTOTITLE_ATTR) === '1' ? '' : (el.getAttribute('title') || '')
    const rawTarget = isLinkWithHref
      ? (
        el.getAttribute(CFC_ORIG_PATH_ATTR)
        || el.getAttribute('data-file-path')
        || el.getAttribute('href')
        || safeTitle
        || el.textContent
        || ''
      )
      : (
        el.getAttribute(CFC_ORIG_PATH_ATTR)
        || el.getAttribute('data-file-path')
        || safeTitle
        || el.getAttribute('href')
        || el.textContent
        || ''
      )
    const info = resolveFileLanguageBadge(rawTarget) || resolveFileLanguageBadge(el.textContent || '')
    if (info) {
      cfcSetAttr(el, CFC_FILE_ATTR, 'link')
      cfcSetAttr(el, CFC_LANG_ATTR, info.badge)
      cfcSetAttr(el, CFC_TONE_ATTR, info.tone)
    } else {
      cfcSetAttr(el, CFC_FILE_ATTR, 'link')
      el.removeAttribute(CFC_LANG_ATTR)
      el.removeAttribute(CFC_TONE_ATTR)
    }
    if (String(el.tagName || '').toUpperCase() === 'A') {
      const parsed = parseChipFileTarget(rawTarget)
      if (clickable && parsed.path && isSafeChipPath(parsed.path)) {
        cfcApplyClickableAttrs(el, false)
      } else {
        cfcClearClickableAttrs(el)
      }
    }
    count += 1
  }

  // 2. GitHub PR / Issue / Comment / Release / Commit / Blob links
  const ghLinks = root.querySelectorAll('a[href*="github.com/"]')
  for (let i = 0; i < ghLinks.length; i += 1) {
    const a = ghLinks[i]
    if (!a || a.closest?.(CFC_EXCLUDED_ANCESTOR_SEL)) continue
    if (!a.closest?.(CFC_MARKDOWN_SEL)) continue
    if (a.querySelector?.('img, picture')) continue
    const href = a.getAttribute('href') || ''
    const label = a.textContent || ''
    const gh = classifyGithubLink(href, label)
    if (!gh) continue
    cfcClearClickableAttrs(a)
    if (gh.kind === 'blob-file' && gh.fileBadge) {
      a.removeAttribute(CFC_GH_ATTR)
      cfcSetAttr(a, CFC_FILE_ATTR, 'link')
      cfcSetAttr(a, CFC_LANG_ATTR, gh.fileBadge.badge)
      cfcSetAttr(a, CFC_TONE_ATTR, gh.fileBadge.tone)
    } else {
      a.removeAttribute(CFC_FILE_ATTR)
      a.removeAttribute(CFC_LANG_ATTR)
      a.removeAttribute(CFC_TONE_ATTR)
      cfcSetAttr(a, CFC_GH_ATTR, gh.kind)
    }
    count += 1
  }

  // 3. Plain inline `<code>` spans representing filenames (`client.js`, `src/client/main.js`, etc.)
  const codes = root.querySelectorAll('code')
  for (let i = 0; i < codes.length; i += 1) {
    const codeEl = codes[i]
    if (!codeEl || codeEl.closest?.(CFC_EXCLUDED_ANCESTOR_SEL)) continue
    // Never double-wrap `<code>` already inside a link, button, or heading
    if (codeEl.closest?.('a, button, h1, h2, h3, h4, h5, h6')) {
      if (codeEl.hasAttribute(CFC_FILE_ATTR) || codeEl.hasAttribute(CFC_WRAP_ATTR)) cfcRemoveChipAttrs(codeEl)
      continue
    }
    if (!codeEl.closest?.(CFC_MARKDOWN_SEL)) continue
    // Strip outer `<code>` chrome when DSH wraps `<button class="*_fileMention">` inside `<code>`
    if (codeEl.querySelector?.('button[class*="_fileMention"], button[class*="_fileLink"], a[data-op-file-chip], a[data-op-gh-chip]')) {
      codeEl.removeAttribute(CFC_FILE_ATTR)
      codeEl.removeAttribute(CFC_LANG_ATTR)
      codeEl.removeAttribute(CFC_TONE_ATTR)
      cfcClearClickableAttrs(codeEl)
      cfcSetAttr(codeEl, CFC_WRAP_ATTR, '1')
      continue
    }
    if (codeEl.hasAttribute(CFC_WRAP_ATTR)) codeEl.removeAttribute(CFC_WRAP_ATTR)

    const rawText = codeEl.textContent || ''
    const info = classifyInlineCodeFilename(rawText)
    if (info) {
      cfcSetAttr(codeEl, CFC_FILE_ATTR, 'code')
      cfcSetAttr(codeEl, CFC_LANG_ATTR, info.badge)
      cfcSetAttr(codeEl, CFC_TONE_ATTR, info.tone)
      const parsed = parseChipFileTarget(codeEl.getAttribute('data-file-path') || rawText)
      if (clickable && parsed.path && isSafeChipPath(parsed.path)) {
        cfcApplyClickableAttrs(codeEl, true)
      } else {
        cfcClearClickableAttrs(codeEl)
      }
      count += 1
    } else if (codeEl.hasAttribute(CFC_FILE_ATTR) || codeEl.hasAttribute(CFC_CLICK_ATTR)) {
      cfcRemoveChipAttrs(codeEl)
    }
  }

  return count
}

export function clearChatMarkdownChips(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return
  try {
    const decorated = root.querySelectorAll(
      `[${CFC_FILE_ATTR}], [${CFC_GH_ATTR}], [${CFC_WRAP_ATTR}], [${CFC_CLICK_ATTR}], [${CFC_TAB_ATTR}], [${CFC_BUSY_ATTR}], [${CFC_MISS_ATTR}], [${CFC_AUTOTITLE_ATTR}], [${CFC_ORIG_PATH_ATTR}]`
    )
    for (let i = 0; i < decorated.length; i += 1) {
      cfcRemoveChipAttrs(decorated[i])
    }
  } catch { /* optional DOM */ }
}

function readSessionWorkspace(getService, sessionId) {
  const sid = sessionId == null ? '' : String(sessionId).trim()
  if (!sid) return { cwd: '', hostId: undefined }
  const sessions = getService('sessions')
  let execHost
  let bindingCwd
  try {
    const binding = sessions?.binding?.(sid)
    execHost = binding?.session?.projections?.faceOf?.('workingDirectoryHost')?.getSnapshot?.()
    if (typeof binding?.session?.executionWorkingDirectory === 'function') {
      bindingCwd = binding.session.executionWorkingDirectory()
    } else if (typeof binding?.session?.workingDirectory === 'function') {
      bindingCwd = binding.session.workingDirectory()
    }
  } catch { /* optional session binding */ }

  let listedCwd
  try {
    const byId = sessions?.list?.getSnapshot?.()?.byId
    const row = byId && Object.prototype.hasOwnProperty.call(byId, sid) ? byId[sid] : undefined
    if (typeof row?.projectionValues?.workingDirectory === 'string') {
      listedCwd = row.projectionValues.workingDirectory
    } else if (typeof row?.cwd === 'string') {
      listedCwd = row.cwd
    }
  } catch { /* optional session list */ }

  const cwd = (typeof execHost?.cwd === 'string' && execHost.cwd)
    || (typeof bindingCwd === 'string' && bindingCwd)
    || (typeof listedCwd === 'string' && listedCwd)
    || ''
  const hostId = typeof execHost?.id === 'string' && execHost.id.length > 0 ? execHost.id : undefined
  return { cwd, hostId }
}

function findKnownPathInSessionContext(doc, chipEl, cleanPath, sessionId, cwd, homeDir, getService) {
  const collectFromScope = (scopeRoot, includePathedCodeChips = false) => {
    if (!scopeRoot || typeof scopeRoot.querySelectorAll !== 'function') return []
    const out = []
    const selector = includePathedCodeChips
      ? 'button[class*="_fileLink"][title], button[class*="_fileMention"][title], [data-file-path], [data-presented-file], a[href^="file:"], code[data-op-file-chip="code"]'
      : 'button[class*="_fileLink"][title], button[class*="_fileMention"][title], [data-file-path], [data-presented-file], a[href^="file:"]'
    const nodes = scopeRoot.querySelectorAll(selector)
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i]
      if (!n || n === chipEl) continue
      const refKind = n.getAttribute?.('data-ref-chip')
      if (refKind && refKind !== 'file') continue
      if (!prismOwnsNode(n, sessionId)) continue
      const isCodeChip = String(n.tagName || '').toUpperCase() === 'CODE'
      const isLinkNode = String(n.tagName || '').toUpperCase() === 'A' || Boolean(n.getAttribute?.('href'))
      const safeTitle = n.getAttribute?.(CFC_AUTOTITLE_ATTR) === '1' ? '' : (n.getAttribute?.('title') || '')
      const cand = isCodeChip
        ? (n.getAttribute?.(CFC_ORIG_PATH_ATTR) || n.getAttribute?.('data-file-path') || n.textContent || '')
        : isLinkNode
          ? (
            n.getAttribute?.(CFC_ORIG_PATH_ATTR)
            || n.getAttribute?.('data-file-path')
            || n.getAttribute?.('data-presented-file')
            || n.getAttribute?.('href')
            || safeTitle
            || ''
          )
          : (
            n.getAttribute?.(CFC_ORIG_PATH_ATTR)
            || n.getAttribute?.('data-file-path')
            || n.getAttribute?.('data-presented-file')
            || safeTitle
            || n.getAttribute?.('href')
            || ''
          )
      const parsed = parseChipFileTarget(cand)
      if (!parsed.path) continue
      // Only borrow context from another `<code>` chip if it already carries a directory path
      if (isCodeChip && !parsed.path.includes('/') && !parsed.path.includes('\\')) continue
      const expanded = expandChipHomePath(parsed.path, homeDir)
      if (expanded && isSafeChipPath(expanded)) out.push(expanded)
    }
    return out
  }

  // 1. Prefer an explicit file mention/link or pathed sibling chip inside the same message bubble or turn
  const turnRoot = chipEl?.closest?.('[data-message-bubble], [data-chat-turn], article')
  if (turnRoot) {
    const turnMatch = pickBestWorkspaceFileMatch(collectFromScope(turnRoot, true), cleanPath)
    if (turnMatch) return resolveChipWorkspacePath(cwd, turnMatch, homeDir)
  }

  // 2. Check explicit file mentions across the session + open tabs in DSH right sidebar
  const sessionCands = collectFromScope(doc, false)
  try {
    const sr = getService('sidebarRight')
    const openTabs = sr?.openTabs?.getSnapshot?.()
    if (Array.isArray(openTabs)) {
      const scope = { sessionId, cwd }
      for (let i = 0; i < openTabs.length; i += 1) {
        const tabPath = nativeTabPath(openTabs[i], scope)
        if (tabPath && isSafeChipPath(tabPath)) sessionCands.push(tabPath)
      }
    }
  } catch { /* optional sidebarRight */ }

  const sessionMatch = pickBestWorkspaceFileMatch(sessionCands, cleanPath)
  if (sessionMatch) return resolveChipWorkspacePath(cwd, sessionMatch, homeDir)

  // 3. Fallback to pathed inline-code chips elsewhere in the same session
  const pathedCodeMatch = pickBestWorkspaceFileMatch(collectFromScope(doc, true), cleanPath)
  return pathedCodeMatch ? resolveChipWorkspacePath(cwd, pathedCodeMatch, homeDir) : ''
}

const CFC_COMMON_SOURCE_SUBDIRS = Object.freeze([
  '',
  'src',
  'src/client',
  'src/client/features',
  'src/client/styles',
  'src/client/components',
  'src/host',
  'src/server',
  'src/shared',
  'lib',
  'scripts',
  'test',
  'tests',
  'docs',
])

const CFC_REPO_BOUNDARY_RE = /^([A-Za-z]:[\\/][^\r\n]+?|\/[^\r\n]+?)[\\/](?:src|test|tests|scripts|lib|packages|docs|client|server|host)(?:[\\/]|$)/i

function isSafeDirectoryRoot(dirPath) {
  const s = String(dirPath || '').trim().replace(/[\\/]+$/, '')
  if (!s || s.length > CFC_MAX_PATH_LEN) return false
  if (!isAbsoluteWorkspacePath(s)) return false
  if (/[\u0000-\u001f\u007f]/.test(s)) return false
  if (/^(?:\\\\|\/\/)/.test(s)) return false
  const parts = s.split(/[\\/]/)
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] === '..') return false
  }
  if (/(?:^|[\\/])\.(?:ssh|aws|kube|gnupg)(?:[\\/]|$)/i.test(s)) return false
  return true
}

function cleanExtractedToken(raw) {
  return String(raw || '').trim().replace(/^[("'`,;:[{]+|[)"'`,;:\]}.!?]+$/g, '')
}

/**
 * Extract file path candidates and referenced external project roots from raw
 * session text / tool arguments / tool outputs (`uiConversation` memory).
 */
export function extractPathsAndRootsFromText(text, homeDir = '', acc = null) {
  const out = acc || {
    files: [],
    roots: [],
    dshPackages: [],
    _fileSet: new Set(),
    _rootSet: new Set(),
    _pkgSet: new Set(),
  }
  const src = String(text || '')
  if (!src) return out

  const addRoot = (rawDir) => {
    if (out.roots.length >= 16) return
    const expanded = expandChipHomePath(cleanExtractedToken(rawDir), homeDir).replace(/[\\/]+$/, '')
    if (!isSafeDirectoryRoot(expanded)) return
    const key = expanded.replace(/\\/g, '/').toLowerCase()
    if (!out._rootSet.has(key)) {
      out._rootSet.add(key)
      out.roots.push(expanded)
    }
  }

  const addFileOrDirCandidate = (rawToken) => {
    const cleaned = cleanExtractedToken(rawToken)
    if (!cleaned || cleaned.length < 3 || cleaned.length > 320) return
    const parsed = parseChipFileTarget(cleaned)
    const expanded = expandChipHomePath(parsed.path, homeDir)
    if (!expanded) return

    if (isAbsoluteWorkspacePath(expanded)) {
      const boundary = CFC_REPO_BOUNDARY_RE.exec(expanded)
      if (boundary && boundary[1]) addRoot(boundary[1])
      const lastSegment = expanded.replace(/\\/g, '/').split('/').pop() || ''
      const looksLikeFile = resolveFileLanguageBadge(expanded) !== null || /\.[A-Za-z0-9]{1,10}$/.test(lastSegment)
      if (looksLikeFile && isSafeChipPath(expanded)) {
        const fKey = expanded.replace(/\\/g, '/').toLowerCase()
        if (!out._fileSet.has(fKey) && out.files.length < 120) {
          out._fileSet.add(fKey)
          out.files.push(expanded)
        }
        const lastSep = Math.max(expanded.lastIndexOf('/'), expanded.lastIndexOf('\\'))
        if (lastSep > 2) addRoot(expanded.slice(0, lastSep))
      } else {
        addRoot(expanded)
      }
      return
    }

    if ((expanded.includes('/') || expanded.includes('\\')) && isSafeChipPath(expanded)) {
      const fKey = expanded.replace(/\\/g, '/').toLowerCase()
      if (!out._fileSet.has(fKey) && out.files.length < 120) {
        out._fileSet.add(fKey)
        out.files.push(expanded)
      }
    }
  }

  // 1. Windows absolute paths (`C:\...` or `C:/...`) & home paths (`~/...` or `~\...`)
  const absWinOrTildeRe = /(?:[A-Za-z]:|~)[\\/](?:[^\s"'`<>|*?:;\r\n(),[\]{}]+[\\/])*[^\s"'`<>|*?:;\r\n(),[\]{}]+/g
  let m
  while ((m = absWinOrTildeRe.exec(src)) !== null) {
    addFileOrDirCandidate(m[0])
  }

  // 2. POSIX absolute paths (`/Users/...`, `/home/...`, `/workspace/...`) & multi-segment source paths (`src/client/...`)
  const posixOrRelRe = /(?:^|[\s"'`([{:;=])((?:\/(?:Users|home|workspace|opt|var|srv|tmp|etc|mnt|Volumes)\/|(?:\.\/)?(?:src|lib|app|packages|plugins|test|tests|scripts|docs|config|client|server|shared|host)[\\/])[A-Za-z0-9_./\\-]+)/gm
  while ((m = posixOrRelRe.exec(src)) !== null) {
    addFileOrDirCandidate(m[1])
  }

  // 3. Installed DSH plugin package identifiers (`dsh-obsidian-prism`, `dsh-ops`, etc.)
  const dshPkgRe = /\bdsh-[a-z0-9][a-z0-9-]{1,48}\b/gi
  while ((m = dshPkgRe.exec(src)) !== null) {
    const pkg = m[0].toLowerCase()
    if (!out._pkgSet.has(pkg) && out.dshPackages.length < 8) {
      out._pkgSet.add(pkg)
      out.dshPackages.push(pkg)
    }
  }

  return out
}

function extractSessionMemoryHints(getService, doc, chipEl, sessionId, homeDir) {
  const acc = extractPathsAndRootsFromText('', homeDir)

  // First scan the current turn's visible text so local turn references rank first
  const turnRoot = chipEl?.closest?.('[data-message-bubble], [data-chat-turn], article')
  if (turnRoot && typeof turnRoot.textContent === 'string') {
    extractPathsAndRootsFromText(turnRoot.textContent.slice(0, 24000), homeDir, acc)
  }

  // Next scan DSH 0.4.0's in-memory `uiConversation` chat node store (includes collapsed tool calls & scrolled-off turns!)
  try {
    const sessions = getService('sessions')
    const uiConversation = getService('uiConversation')
    const binding = sessions?.binding?.(sessionId)
    const chatTarget = binding && typeof uiConversation?.binding === 'function'
      ? uiConversation.binding(binding)?.target?.('chat')
      : null
    const snapshot = chatTarget?.getSnapshot?.()
    const valuesIter = typeof snapshot?.nodes?.values === 'function' ? snapshot.nodes.values() : null
    if (valuesIter) {
      const nodes = Array.from(valuesIter)
      let budget = 240000
      const scanChunk = (chunk) => {
        if (!chunk || typeof chunk !== 'string' || budget <= 0) return
        const slice = chunk.length > budget ? chunk.slice(0, budget) : chunk
        budget -= slice.length
        extractPathsAndRootsFromText(slice, homeDir, acc)
      }
      const visitTool = (tool) => {
        if (!tool || typeof tool !== 'object' || budget <= 0) return
        const rawArgs = tool.call?.argsRaw ?? tool.argsRaw
        if (typeof rawArgs === 'string' && rawArgs) {
          try {
            const parsedArgs = JSON.parse(rawArgs)
            if (parsedArgs && typeof parsedArgs === 'object') {
              for (const k of ['cwd', 'workdir', 'working_directory', 'directory', 'dir', 'root', 'Cwd']) {
                if (typeof parsedArgs[k] === 'string') scanChunk(parsedArgs[k])
              }
              for (const k of ['file_path', 'filePath', 'path', 'Path', 'target_file', 'TargetFile', 'uri', 'command', 'CommandLine', 'text']) {
                if (typeof parsedArgs[k] === 'string') scanChunk(parsedArgs[k])
              }
            }
          } catch {
            scanChunk(rawArgs)
          }
        }
        if (Array.isArray(tool.content)) {
          for (let c = 0; c < tool.content.length && budget > 0; c += 1) {
            const item = tool.content[c]
            if (typeof item?.text === 'string') scanChunk(item.text)
          }
        }
        if (Array.isArray(tool.subCalls)) {
          for (let s = 0; s < tool.subCalls.length && budget > 0; s += 1) visitTool(tool.subCalls[s])
        }
      }

      for (let i = nodes.length - 1; i >= 0 && i >= nodes.length - 160 && budget > 0; i -= 1) {
        const node = nodes[i]
        if (!node || typeof node !== 'object') continue
        if (node.kind === 'tool-call' && node.data?.root) {
          visitTool(node.data.root)
        } else if (node.kind === 'assistant-step' && Array.isArray(node.data?.blocks)) {
          for (let b = 0; b < node.data.blocks.length && budget > 0; b += 1) {
            const blk = node.data.blocks[b]
            if (typeof blk?.text === 'string') scanChunk(blk.text)
          }
        } else if (node.kind === 'user' && Array.isArray(node.data?.content)) {
          for (let b = 0; b < node.data.content.length && budget > 0; b += 1) {
            const blk = node.data.content[b]
            if (typeof blk?.text === 'string') scanChunk(blk.text)
          }
        }
      }
    }
  } catch { /* optional uiConversation memory */ }

  // Also scan conversation header / visible chat text for DSH plugin names if not yet found
  if (doc && typeof doc.querySelector === 'function') {
    try {
      const convEl = chipEl?.closest?.('[data-conversation-content]') || doc.querySelector('[data-conversation-content]')
      if (convEl && typeof convEl.textContent === 'string') {
        extractPathsAndRootsFromText(convEl.textContent.slice(0, 24000), homeDir, acc)
      }
    } catch { /* ignore */ }
  }

  // If the conversation discusses an installed `dsh-*` plugin and `homeDir` is known, add its live desktop profile path
  if (homeDir && acc.dshPackages.length > 0) {
    for (let i = 0; i < acc.dshPackages.length; i += 1) {
      const pkg = acc.dshPackages[i]
      const profilePkgDir = resolveChipWorkspacePath(
        homeDir,
        `.dsh/profiles/desktop/node_modules/${pkg}`,
        homeDir,
      )
      if (isSafeDirectoryRoot(profilePkgDir)) {
        const key = profilePkgDir.replace(/\\/g, '/').toLowerCase()
        if (!acc._rootSet.has(key) && acc.roots.length < 20) {
          acc._rootSet.add(key)
          acc.roots.push(profilePkgDir)
        }
      }
    }
  }

  return acc
}

function collectTurnDirectoryHints(turnRoot, chipEl, sessionId, homeDir) {
  if (!turnRoot || typeof turnRoot.querySelectorAll !== 'function') return []
  const seen = new Set()
  const dirs = []
  const nodes = turnRoot.querySelectorAll(
    'button[class*="_fileLink"][title], button[class*="_fileMention"][title], [data-file-path], code[data-op-file-chip="code"]'
  )
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i]
    if (!n || n === chipEl || !prismOwnsNode(n, sessionId)) continue
    const raw = n.getAttribute?.('data-file-path') || n.getAttribute?.('title') || n.textContent || ''
    const parsed = parseChipFileTarget(raw)
    const expanded = expandChipHomePath(parsed.path, homeDir)
    if (!expanded || !isAbsoluteWorkspacePath(expanded) || !isSafeChipPath(expanded)) continue
    const lastSep = Math.max(expanded.lastIndexOf('/'), expanded.lastIndexOf('\\'))
    if (lastSep <= 0) continue
    const dir = expanded.slice(0, lastSep)
    const key = dir.replace(/\\/g, '/').toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      dirs.push(dir)
      if (dirs.length >= 4) break
    }
  }
  return dirs
}

function runDisposer(handle) {
  if (!handle) return
  try {
    if (typeof handle === 'function') handle()
    else if (typeof handle.dispose === 'function') handle.dispose()
  } catch { /* ignore */ }
}

export function createChatFileChipsController(store, options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null)
  const ctx = options.ctx || null
  if (!doc?.querySelectorAll) {
    return {
      scan: () => 0,
      dispose() {},
      getDebugState: () => ({ destroyed: false, observing: false, clickable: false }),
    }
  }

  let destroyed = false
  let observer = null
  let observing = false
  let timer = null
  let listenersBound = false
  let pointerOrigin = null
  let injectedWorkspaceFiles = null
  let injectedFileReferences = null
  let injectedSidebarRight = null
  let disposeRemoteInject = null
  let disposeSidebarInject = null
  const resolvedCache = new Map()
  const inflightAborts = new Set()
  const missingTimers = new Set()

  // CRITICAL (Cordis 4.3): NEVER fall back to `ctx[name]` when `typeof ctx.get === 'function'`.
  // Direct property access on a Cordis Context proxy throws `cannot get property "..." without inject`,
  // and `ctx.remote` returns a NamespaceHandler proxy whose `.workspaceFiles` / `.fileReferences` traps throw!
  // Always query Cordis's service store via `ctx.get('remote:workspaceFiles')` / `ctx.get('remote:fileReferences')`.
  const getService = (name) => {
    try {
      if (ctx && typeof ctx.get === 'function') {
        const direct = ctx.get(name)
        if (direct !== undefined) return direct
      } else if (ctx && typeof ctx === 'object') {
        const direct = ctx[name]
        if (direct !== undefined) return direct
      }
    } catch { /* optional Cordis lookup */ }
    if (name === 'remote:workspaceFiles' && injectedWorkspaceFiles) return injectedWorkspaceFiles
    if (name === 'remote:fileReferences' && injectedFileReferences) return injectedFileReferences
    if (name === 'sidebarRight' && injectedSidebarRight) return injectedSidebarRight
    return undefined
  }

  const getWorkspaceFilesService = () => {
    const direct = getService('remote:workspaceFiles')
    if (direct) return direct
    try {
      const legacyRemote = getService('remote')
      return legacyRemote?.workspaceFiles
    } catch {
      return undefined
    }
  }

  const getFileReferencesService = () => {
    const direct = getService('remote:fileReferences')
    if (direct) return direct
    try {
      const legacyRemote = getService('remote')
      return legacyRemote?.fileReferences
    } catch {
      return undefined
    }
  }

  const resolveHomeDir = (cwd) => {
    try {
      const hostInfo = getService('remote:$host')
      if (typeof hostInfo?.home === 'string' && hostInfo.home) return hostInfo.home
    } catch { /* optional */ }
    try {
      const legacyRemote = getService('remote')
      if (typeof legacyRemote?.$host?.home === 'string' && legacyRemote.$host.home) return legacyRemote.$host.home
    } catch { /* optional */ }
    const fromCwd = inferHomeDirFromPath(cwd)
    if (fromCwd) return fromCwd
    try {
      const byId = getService('sessions')?.list?.getSnapshot?.()?.byId
      if (byId && typeof byId === 'object') {
        for (const row of Object.values(byId)) {
          const sample = row?.projectionValues?.workingDirectory || row?.cwd || ''
          const inferred = inferHomeDirFromPath(sample)
          if (inferred) return inferred
        }
      }
    } catch { /* optional */ }
    return ''
  }

  const hasPreviewOpener = () => {
    const sr = getService('sidebarRight')
    if (typeof sr?.openResource === 'function' || typeof sr?.openResourceIn === 'function') return true
    const bs = getService('betterSidebar')
    return typeof bs?.openFile === 'function'
  }

  const cachePut = (key, val, statVerified = false) => {
    if (!key || !val) return
    if (resolvedCache.has(key)) resolvedCache.delete(key)
    resolvedCache.set(key, { path: val, statVerified: Boolean(statVerified) })
    if (resolvedCache.size > CFC_CACHE_LIMIT) {
      const oldest = resolvedCache.keys().next().value
      if (oldest !== undefined) resolvedCache.delete(oldest)
    }
  }

  const resolveChipSessionId = (chipEl) => {
    const owner = chipEl?.closest?.(CFC_SESSION_OWNER_SEL)
    const explicitSid = owner?.getAttribute?.('data-session-id')
      || owner?.getAttribute?.('data-op-session-id')
      || owner?.getAttribute?.('data-conversation-session')
      || owner?.getAttribute?.('data-composer-session')
    if (explicitSid) return String(explicitSid)
    const fallback = prismSessionId(ctx)
    if (fallback != null && String(fallback)) return String(fallback)
    // When running in isolated DOM / tests with an explicit single session in `sessions.list`
    try {
      const byId = getService('sessions')?.list?.getSnapshot?.()?.byId
      const ids = byId ? Object.keys(byId) : []
      if (ids.length === 1) return String(ids[0])
    } catch { /* optional */ }
    return ''
  }

  const openResolvedFileInSidebar = ({ sessionId, resolvedPath, cwd, hostId, line }) => {
    if (!sessionId || !resolvedPath || !isSafeChipPath(resolvedPath)) return false
    const sr = getService('sidebarRight')
    const url = buildSessionFileAddress(sessionId, resolvedPath, hostId)
    const resourceOpts = line !== undefined ? { params: { line } } : undefined
    if (url) {
      let mountedSid
      try { mountedSid = sr?.mounted?.getSnapshot?.() } catch { mountedSid = undefined }
      if (typeof sr?.openResource === 'function' && (mountedSid == null || String(mountedSid) === String(sessionId))) {
        sr.openResource(url, resourceOpts)
        return true
      }
      if (typeof sr?.openResourceIn === 'function') {
        sr.openResourceIn(sessionId, url, resourceOpts)
        return true
      }
      if (typeof sr?.openResource === 'function') {
        sr.openResource(url, resourceOpts)
        return true
      }
    }
    const bs = getService('betterSidebar')
    if (typeof bs?.openFile === 'function') {
      const scope = cwd ? { sessionId: String(sessionId), cwd } : { sessionId: String(sessionId) }
      bs.openFile(scope, resolvedPath)
      return true
    }
    return false
  }

  const flashMissingChip = (chipEl, origPath = '') => {
    if (destroyed || !chipEl || typeof chipEl.setAttribute !== 'function') return false
    try {
      if (!chipEl.hasAttribute(CFC_ORIG_PATH_ATTR)) {
        const preserved = String(
          origPath
          || chipEl.getAttribute('data-file-path')
          || chipEl.getAttribute('href')
          || (chipEl.getAttribute(CFC_AUTOTITLE_ATTR) === '1' ? '' : chipEl.getAttribute('title'))
          || chipEl.textContent
          || ''
        ).trim()
        if (preserved) chipEl.setAttribute(CFC_ORIG_PATH_ATTR, preserved)
      }
      chipEl.setAttribute(CFC_MISS_ATTR, '1')
      if (!chipEl.hasAttribute('title')) {
        const isZh = String(createTranslator(store?.get?.()?.language || 'auto').locale || '').startsWith('zh')
        chipEl.setAttribute(
          'title',
          isZh ? '未在当前会话或关联项目目录中找到该文件' : 'File not found in active session or referenced project directories',
        )
        chipEl.setAttribute(CFC_AUTOTITLE_ATTR, '1')
      }
      const tid = setTimeout(() => {
        missingTimers.delete(tid)
        try { chipEl.removeAttribute(CFC_MISS_ATTR) } catch { /* ignore */ }
      }, 1200)
      missingTimers.add(tid)
    } catch { /* ignore */ }
    return false
  }

  const statRegularFile = async (workspaceFiles, sessionId, candidatePath, hostId, signal) => {
    if (typeof workspaceFiles?.stat !== 'function' || !candidatePath || !isSafeChipPath(candidatePath)) return null
    try {
      const location = hostId ? { hostId, path: candidatePath } : { path: candidatePath }
      const res = await workspaceFiles.stat(sessionId, location, signal)
      if (res && res.ok === true) return true
      if (res && res.ok === false) return false
      return null
    } catch {
      return null
    }
  }

  const resolveViaRemote = async ({ workspaceFiles, fileReferences, sessionId, cleanPath, cwd, homeDir, hostId, turnDirs, memoryHints, signal }) => {
    if (!sessionId || !cleanPath) return { path: '', confirmedMissing: false }
    let sawExplicitNotFound = false

    // 1. Direct `cwd + cleanPath` stat
    if (cwd && typeof workspaceFiles?.stat === 'function') {
      const directPath = resolveChipWorkspacePath(cwd, cleanPath, homeDir)
      const ok = await statRegularFile(workspaceFiles, sessionId, directPath, hostId, signal)
      if (ok === true) return { path: directPath, confirmedMissing: false, statVerified: true }
      if (ok === false) sawExplicitNotFound = true
    }
    if (signal?.aborted) return { path: '', confirmedMissing: false }

    // 2. Official DSH 0.4.0 `workspaceFiles.search` (ripgrep recursive search on `cwd` — works even on historical sessions!)
    if (cwd && typeof workspaceFiles?.search === 'function') {
      try {
        const location = hostId ? { hostId, path: cwd } : { path: cwd }
        const searchQuery = cleanPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
        const searchRes = await workspaceFiles.search(
          sessionId,
          location,
          {
            query: searchQuery,
            excludedPaths: ['node_modules', '.git'],
            includeHidden: true,
            respectGitignore: true,
          },
          signal,
        )
        if (searchRes && searchRes.ok === true && Array.isArray(searchRes.value?.matches)) {
          const matchedRel = pickBestWorkspaceFileMatch(searchRes.value.matches, cleanPath)
          if (matchedRel) {
            return { path: resolveChipWorkspacePath(cwd, matchedRel, homeDir), confirmedMissing: false, statVerified: true }
          }
          sawExplicitNotFound = true
        }
      } catch { /* fail-open to fileReferences */ }
    }
    if (signal?.aborted) return { path: '', confirmedMissing: false }

    // 3. Official `fileReferences.list` (active Agent index or remote execution host)
    if (typeof fileReferences?.list === 'function') {
      const baseName = cleanPath.replace(/\\/g, '/').split('/').pop() || cleanPath
      try {
        const listRes = await fileReferences.list(sessionId, baseName, signal)
        if (listRes && listRes.ok === true && Array.isArray(listRes.value)) {
          const matchedRel = pickBestWorkspaceFileMatch(listRes.value, cleanPath)
          if (matchedRel) {
            return { path: resolveChipWorkspacePath(cwd, matchedRel, homeDir), confirmedMissing: false, statVerified: false }
          }
        }
      } catch { /* fail-open to cross-directory session memory */ }
    }
    if (signal?.aborted) return { path: '', confirmedMissing: false }

    // 4. Cross-directory resolution from `uiConversation` tool-call/message memory & turn directory hints
    //    (e.g., conversation started in `E:\Develop\ARG` while inspecting `dsh-obsidian-prism`!)
    if (typeof workspaceFiles?.stat === 'function') {
      const candidateRoots = []
      const seenRoots = new Set()
      const pushRoot = (r) => {
        if (!r || !isSafeDirectoryRoot(r)) return
        const k = r.replace(/\\/g, '/').toLowerCase()
        if (cwd && cwd.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase() === k) return
        if (!seenRoots.has(k)) {
          seenRoots.add(k)
          candidateRoots.push(r)
        }
      }
      if (Array.isArray(turnDirs)) turnDirs.forEach(pushRoot)
      if (Array.isArray(memoryHints?.roots)) memoryHints.roots.forEach(pushRoot)

      // 4A. Check any full or relative file path captured directly in session memory (`tool.content`, `argsRaw`, earlier turns)
      if (Array.isArray(memoryHints?.files) && memoryHints.files.length > 0) {
        const memMatch = pickBestWorkspaceFileMatch(memoryHints.files, cleanPath)
        if (memMatch) {
          if (isAbsoluteWorkspacePath(memMatch)) {
            const ok = await statRegularFile(workspaceFiles, sessionId, memMatch, hostId, signal)
            if (ok === true) return { path: memMatch, confirmedMissing: false, statVerified: true }
          } else {
            for (const rootDir of [cwd, ...candidateRoots]) {
              if (!rootDir || signal?.aborted) continue
              const joined = resolveChipWorkspacePath(rootDir, memMatch, homeDir)
              const ok = await statRegularFile(workspaceFiles, sessionId, joined, hostId, signal)
              if (ok === true) return { path: joined, confirmedMissing: false, statVerified: true }
            }
          }
        }
      }
      if (signal?.aborted) return { path: '', confirmedMissing: false }

      // 4B. Probe external project roots (direct join for subpaths like `scripts/build.mjs`,
      //     or parallel common-source-subdir probe for bare filenames like `prism-rim.js` / `client.js`)
      const hasSlash = cleanPath.includes('/') || cleanPath.includes('\\')
      const topRoots = candidateRoots.slice(0, 4)
      for (let r = 0; r < topRoots.length; r += 1) {
        if (signal?.aborted) return { path: '', confirmedMissing: false }
        const rootDir = topRoots[r]
        if (hasSlash) {
          const candidate = resolveChipWorkspacePath(rootDir, cleanPath, homeDir)
          const ok = await statRegularFile(workspaceFiles, sessionId, candidate, hostId, signal)
          if (ok === true) return { path: candidate, confirmedMissing: false, statVerified: true }
          if (ok === false) sawExplicitNotFound = true
        } else {
          const probes = CFC_COMMON_SOURCE_SUBDIRS.map((sub) => {
            const rel = sub ? `${sub}/${cleanPath}` : cleanPath
            return resolveChipWorkspacePath(rootDir, rel, homeDir)
          })
          const results = await Promise.all(
            probes.map((p) => statRegularFile(workspaceFiles, sessionId, p, hostId, signal))
          )
          for (let p = 0; p < probes.length; p += 1) {
            if (results[p] === true) return { path: probes[p], confirmedMissing: false, statVerified: true }
            if (results[p] === false) sawExplicitNotFound = true
          }
        }
      }
    }

    return { path: '', confirmedMissing: sawExplicitNotFound }
  }

  const activateChipPreview = async (chipEl) => {
    if (destroyed || !chipEl || !hasPreviewOpener()) return false
    if (chipEl.getAttribute(CFC_BUSY_ATTR) === '1') return false

    const isAnchor = String(chipEl.tagName || '').toUpperCase() === 'A'
    const safeTitle = chipEl.getAttribute(CFC_AUTOTITLE_ATTR) === '1' ? '' : (chipEl.getAttribute('title') || '')
    const rawTarget = isAnchor
      ? (chipEl.getAttribute(CFC_ORIG_PATH_ATTR) || chipEl.getAttribute('data-file-path') || chipEl.getAttribute('href') || safeTitle || '')
      : (chipEl.getAttribute(CFC_ORIG_PATH_ATTR) || chipEl.getAttribute('data-file-path') || chipEl.textContent || '')

    const { path: parsedPath, line } = parseChipFileTarget(rawTarget)
    if (!parsedPath || !isSafeChipPath(parsedPath)) return false

    const sessionId = resolveChipSessionId(chipEl)
    if (!sessionId || !prismOwnsNode(chipEl, sessionId)) return false

    const { cwd, hostId } = readSessionWorkspace(getService, sessionId)
    const homeDir = resolveHomeDir(cwd)
    const cleanPath = expandChipHomePath(parsedPath, homeDir)
    if (!cleanPath || !isSafeChipPath(cleanPath)) return false
    const workspaceFiles = getWorkspaceFilesService()
    const fileReferences = getFileReferencesService()
    let hasStatApi = false
    try { hasStatApi = typeof workspaceFiles?.stat === 'function' } catch { hasStatApi = false }

    // Tier 0: Already absolute path (including expanded `~/...`) or previously cached workspace path
    if (isAbsoluteWorkspacePath(cleanPath)) {
      if (hasStatApi) {
        const ok = await statRegularFile(workspaceFiles, sessionId, cleanPath, hostId)
        if (destroyed) return false
        if (ok === false) return flashMissingChip(chipEl, rawTarget)
      }
      return openResolvedFileInSidebar({ sessionId, resolvedPath: cleanPath, cwd, hostId, line })
    }
    const cacheKey = `${sessionId}\0${cleanPath.toLowerCase()}`
    const cachedEntry = resolvedCache.get(cacheKey)
    const cached = typeof cachedEntry === 'string' ? cachedEntry : cachedEntry?.path
    const cachedStatVerified = Boolean(cachedEntry && typeof cachedEntry === 'object' && cachedEntry.statVerified)
    if (cached && isSafeChipPath(cached)) {
      let cacheValid = true
      if (hasStatApi && cachedStatVerified) {
        const ok = await statRegularFile(workspaceFiles, sessionId, cached, hostId)
        if (destroyed) return false
        if (ok === false) cacheValid = false
      }
      if (cacheValid) {
        try {
          if (openResolvedFileInSidebar({ sessionId, resolvedPath: cached, cwd, hostId, line })) {
            return true
          }
        } catch { /* stale cached target; evict and fall through to re-resolve */ }
      }
      resolvedCache.delete(cacheKey)
    }

    // Tier 1: Synchronous match against explicit file mentions/links/openTabs in the same session
    const domMatch = findKnownPathInSessionContext(doc, chipEl, cleanPath, sessionId, cwd, homeDir, getService)
    if (domMatch && isSafeChipPath(domMatch)) {
      const domStat = hasStatApi ? await statRegularFile(workspaceFiles, sessionId, domMatch, hostId) : null
      if (domStat !== false) {
        if (destroyed) return false
        cachePut(cacheKey, domMatch, domStat === true)
        return openResolvedFileInSidebar({ sessionId, resolvedPath: domMatch, cwd, hostId, line })
      }
    }

    // Tier 2: Official DSH 0.4.0 `remote:workspaceFiles` (`stat` + ripgrep `search`) & `remote:fileReferences` + `uiConversation` memory
    let canQueryRemote = false
    try {
      canQueryRemote = Boolean(
        hasStatApi || typeof workspaceFiles?.search === 'function' || typeof fileReferences?.list === 'function'
      )
    } catch {
      canQueryRemote = false
    }
    let confirmedMissing = false
    if (canQueryRemote) {
      const turnRoot = chipEl?.closest?.('[data-message-bubble], [data-chat-turn], article')
      const turnDirs = collectTurnDirectoryHints(turnRoot, chipEl, sessionId, homeDir)
      const memoryHints = extractSessionMemoryHints(getService, doc, chipEl, sessionId, homeDir)
      const abortCtrl = typeof AbortController === 'function' ? new AbortController() : null
      let timeoutId = null
      if (abortCtrl) {
        inflightAborts.add(abortCtrl)
        timeoutId = setTimeout(() => {
          try { abortCtrl.abort() } catch { /* ignore */ }
        }, CFC_REMOTE_TIMEOUT_MS)
      }
      try {
        chipEl.setAttribute(CFC_BUSY_ATTR, '1')
        const remoteRes = await resolveViaRemote({
          workspaceFiles,
          fileReferences,
          sessionId,
          cleanPath,
          cwd,
          homeDir,
          hostId,
          turnDirs,
          memoryHints,
          signal: abortCtrl?.signal,
        })
        if (destroyed || abortCtrl?.signal?.aborted) return false
        confirmedMissing = Boolean(remoteRes?.confirmedMissing)
        if (remoteRes?.path && isSafeChipPath(remoteRes.path)) {
          cachePut(cacheKey, remoteRes.path, Boolean(remoteRes.statVerified))
          return openResolvedFileInSidebar({ sessionId, resolvedPath: remoteRes.path, cwd, hostId, line })
        }
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId)
        if (abortCtrl) inflightAborts.delete(abortCtrl)
        try { chipEl.removeAttribute(CFC_BUSY_ATTR) } catch { /* ignore */ }
      }
    }

    // Never slam open a broken red "File not found" sidebar tab when `workspaceFiles.stat`/`search` already proved the file doesn't exist!
    if (confirmedMissing) {
      return flashMissingChip(chipEl, rawTarget)
    }

    // Tier 3: Direct workspace `cwd` join fallback (for DSH 0.2.x / hosts without `workspaceFiles.stat`)
    if (destroyed) return false
    const fallbackPath = resolveChipWorkspacePath(cwd, cleanPath, homeDir)
    if (!fallbackPath || !isSafeChipPath(fallbackPath)) return false
    const sr = getService('sidebarRight')
    const hasResourceApi = typeof sr?.openResource === 'function' || typeof sr?.openResourceIn === 'function'
    if (!hasResourceApi && !isAbsoluteWorkspacePath(fallbackPath)) return false
    return openResolvedFileInSidebar({ sessionId, resolvedPath: fallbackPath, cwd, hostId, line })
  }

  const resolveEventElement = (ev) => {
    const raw = ev?.target
    if (!raw) return null
    if (typeof raw.closest === 'function') return raw
    return raw.parentElement && typeof raw.parentElement.closest === 'function' ? raw.parentElement : null
  }

  const onPointerDown = (ev) => {
    pointerOrigin = ev && ev.button === 0
      ? { x: Number(ev.clientX) || 0, y: Number(ev.clientY) || 0 }
      : null
  }

  const onClick = (ev) => {
    const origin = pointerOrigin
    pointerOrigin = null
    if (destroyed || !ev || !isEnabled() || !hasPreviewOpener()) return
    const target = resolveEventElement(ev)
    if (!target) return
    const chipEl = target.closest(
      `code[${CFC_FILE_ATTR}="code"][${CFC_CLICK_ATTR}="1"], code[${CFC_FILE_ATTR}="code"], a[${CFC_FILE_ATTR}="link"][${CFC_CLICK_ATTR}="1"]`
    )
    if (!chipEl) return
    if (!chipEl.hasAttribute(CFC_CLICK_ATTR)) {
      const parsed = parseChipFileTarget(chipEl.getAttribute('data-file-path') || chipEl.textContent || '')
      if (!parsed.path || !isSafeChipPath(parsed.path)) return
    }
    if ((ev.button !== undefined && ev.button !== 0) || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
    if (typeof ev.detail === 'number' && ev.detail > 1) return
    if (typeof ev.detail !== 'number' || ev.detail !== 0) {
      if (origin && Math.hypot((Number(ev.clientX) || 0) - origin.x, (Number(ev.clientY) || 0) - origin.y) > 4) {
        return
      }
      try {
        const sel = doc.getSelection?.()
        if (sel && sel.isCollapsed === false) return
      } catch { /* ignore */ }
    }
    ev.preventDefault?.()
    ev.stopPropagation?.()
    void activateChipPreview(chipEl)
  }

  const onKeyDown = (ev) => {
    if (destroyed || !ev || ev.defaultPrevented || ev.repeat || ev.isComposing) return
    if (ev.key !== 'Enter' && ev.key !== ' ') return
    if (!isEnabled() || !hasPreviewOpener()) return
    const target = resolveEventElement(ev)
    if (!target) return
    const chipEl = target.closest(`code[${CFC_FILE_ATTR}="code"][${CFC_CLICK_ATTR}="1"]`)
    if (!chipEl) return
    ev.preventDefault?.()
    ev.stopPropagation?.()
    void activateChipPreview(chipEl)
  }

  const bindListeners = () => {
    if (listenersBound || typeof doc.addEventListener !== 'function') return
    doc.addEventListener('pointerdown', onPointerDown, true)
    doc.addEventListener('click', onClick)
    doc.addEventListener('keydown', onKeyDown)
    listenersBound = true
  }

  const unbindListeners = () => {
    if (!listenersBound || typeof doc.removeEventListener !== 'function') return
    doc.removeEventListener('pointerdown', onPointerDown, true)
    doc.removeEventListener('click', onClick)
    doc.removeEventListener('keydown', onKeyDown)
    listenersBound = false
    pointerOrigin = null
  }

  const abortInflight = () => {
    for (const ctrl of inflightAborts) {
      try { ctrl.abort() } catch { /* ignore */ }
    }
    inflightAborts.clear()
    for (const tid of missingTimers) {
      clearTimeout(tid)
    }
    missingTimers.clear()
  }

  const isEnabled = () => {
    const cfg = store?.get?.()
    return Boolean(cfg && cfg.enabled !== false && cfg.chatFileChips !== false)
  }

  const stopObserving = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (observer && observing) {
      try { observer.disconnect() } catch { /* ignore */ }
      observing = false
    }
  }

  const scan = () => {
    if (destroyed) return 0
    if (!isEnabled()) {
      stopObserving()
      unbindListeners()
      abortInflight()
      clearChatMarkdownChips(doc)
      return 0
    }
    bindListeners()
    startObserving()
    return decorateChatMarkdownChips(doc, { clickable: hasPreviewOpener() })
  }

  const schedule = () => {
    if (destroyed || !isEnabled()) return
    if (timer === null) {
      timer = setTimeout(() => {
        timer = null
        scan()
      }, 64)
    }
  }

  function startObserving() {
    if (destroyed || observing || typeof MutationObserver !== 'function') return
    const target = doc.body || doc.documentElement
    if (!target) return
    try {
      if (!observer) {
        observer = new MutationObserver((records) => {
          if (destroyed || timer !== null) return
          for (let i = 0; i < records.length; i += 1) {
            const rec = records[i]
            if (rec.type === 'childList' && (rec.addedNodes?.length || rec.removedNodes?.length)) {
              schedule()
              return
            }
          }
        })
      }
      observer.observe(target, { childList: true, subtree: true })
      observing = true
    } catch {
      observer = null
      observing = false
    }
  }

  // Acquire late-bound Cordis `remote:workspaceFiles` / `remote:fileReferences` / `sidebarRight` fail-open
  try {
    if ((!getWorkspaceFilesService() || !getFileReferencesService()) && typeof ctx?.inject === 'function') {
      disposeRemoteInject = ctx.inject(['remote:workspaceFiles', 'remote:fileReferences'], (child) => {
        try {
          injectedWorkspaceFiles = typeof child?.get === 'function' ? (child.get('remote:workspaceFiles') ?? null) : null
          injectedFileReferences = typeof child?.get === 'function' ? (child.get('remote:fileReferences') ?? null) : null
        } catch {
          injectedWorkspaceFiles = null
          injectedFileReferences = null
        }
        return () => {
          injectedWorkspaceFiles = null
          injectedFileReferences = null
        }
      })
    }
  } catch { /* optional Cordis inject */ }

  try {
    if (!hasPreviewOpener() && typeof ctx?.inject === 'function') {
      disposeSidebarInject = ctx.inject(['sidebarRight'], (child) => {
        try {
          injectedSidebarRight = typeof child?.get === 'function' ? (child.get('sidebarRight') ?? null) : null
          if (!destroyed && injectedSidebarRight) schedule()
        } catch { injectedSidebarRight = null }
        return () => { injectedSidebarRight = null }
      })
    }
  } catch { /* optional Cordis inject */ }

  const syncMode = () => {
    if (destroyed) return
    if (!isEnabled()) {
      stopObserving()
      unbindListeners()
      abortInflight()
      clearChatMarkdownChips(doc)
      return
    }
    scan()
  }

  const unsub = store?.subscribe?.(syncMode)
  syncMode()

  return {
    scan,
    activateChipPreview,
    dispose() {
      if (destroyed) return
      destroyed = true
      stopObserving()
      unbindListeners()
      abortInflight()
      resolvedCache.clear()
      observer = null
      runDisposer(disposeRemoteInject)
      disposeRemoteInject = null
      injectedWorkspaceFiles = null
      injectedFileReferences = null
      runDisposer(disposeSidebarInject)
      disposeSidebarInject = null
      injectedSidebarRight = null
      try { unsub?.() } catch { /* ignore */ }
      clearChatMarkdownChips(doc)
    },
    getDebugState: () => ({ destroyed, observing, clickable: hasPreviewOpener(), cacheSize: resolvedCache.size }),
  }
}
