// Modular StorageAdapter boundary for zero-backend local editing.
// A future GitHubAppAdapter implements the same interface:
//   { name, writable, load(), save(keymapText), diff(baseline, current), commit?(message, keymapText) }

import { unifiedDiff } from './diff.js'

const IDB_NAME = 'totem-editor'
const IDB_STORE = 'handles'
const IDB_KEY = 'repo'

export function isFileSystemAccessSupported() {
  return typeof globalThis.showDirectoryPicker === 'function'
}

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = globalThis.indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveDirectoryHandle(handle) {
  try {
    const db = await openHandleDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put(handle, IDB_KEY)
      tx.oncomplete = () => resolve(undefined)
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // Handle persistence is best-effort.
  }
}

export async function loadDirectoryHandle() {
  try {
    const db = await openHandleDb()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

async function fetchFirstOk(urls) {
  let lastErr = null
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (res.ok) return await res.text()
      lastErr = new Error(`${url}: ${res.status}`)
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr ?? new Error(`Failed to fetch ${urls.join(', ')}`)
}

/**
 * Loads published defaults (./defaults/*) or local checkout files (../config/*).
 */
export function createStaticFetchAdapter() {
  return {
    name: 'static',
    label: 'defaults (read-only)',
    writable: false,
    async load() {
      const [keymapText, infoText, drawerYaml] = await Promise.all([
        fetchFirstOk(['./defaults/totem.keymap', '../config/totem.keymap']),
        fetchFirstOk(['./defaults/info.json', '../config/info.json']),
        fetchFirstOk(['./defaults/keymap_drawer.config.yaml', '../keymap_drawer.config.yaml']),
      ])
      return {
        keymapText,
        info: JSON.parse(infoText),
        drawerYaml,
        sourceLabel: 'defaults (read-only)',
        writable: false,
      }
    },
    async save() {
      throw new Error('Read-only source. Press g o to open local repo, or use :copy / :download.')
    },
    diff(baseline, current) {
      return unifiedDiff(baseline, current)
    },
  }
}

async function resolveOptionalFile(dirHandle, pathParts) {
  let cur = dirHandle
  for (let i = 0; i < pathParts.length - 1; i++) {
    try {
      cur = await cur.getDirectoryHandle(pathParts[i])
    } catch {
      return null
    }
  }
  try {
    return await cur.getFileHandle(pathParts[pathParts.length - 1])
  } catch {
    return null
  }
}

async function readText(fileHandle) {
  const file = await fileHandle.getFile()
  return await file.text()
}

/**
 * File System Access API adapter (read/write local config/totem.keymap).
 */
export function createFileSystemAdapter(initialHandle = null, fallbackLoader = null) {
  let dirHandle = initialHandle
  let keymapHandle = null

  async function resolveFiles(handle) {
    let km = await resolveOptionalFile(handle, ['config', 'totem.keymap'])
    let infoHandle = await resolveOptionalFile(handle, ['config', 'info.json'])
    let drawerHandle = await resolveOptionalFile(handle, ['keymap_drawer.config.yaml'])
    if (!km) {
      km = await resolveOptionalFile(handle, ['totem.keymap'])
      if (km) {
        infoHandle = infoHandle ?? (await resolveOptionalFile(handle, ['info.json']))
      }
    }
    if (!km) {
      throw new Error('Could not find config/totem.keymap or totem.keymap in selected folder')
    }
    keymapHandle = km
    const keymapText = await readText(km)
    let info = null
    let drawerYaml = null
    if (infoHandle) info = JSON.parse(await readText(infoHandle))
    if (drawerHandle) drawerYaml = await readText(drawerHandle)
    if ((!info || drawerYaml === null) && fallbackLoader) {
      const fb = await fallbackLoader()
      info = info ?? fb.info
      drawerYaml = drawerYaml ?? fb.drawerYaml
    }
    return {
      keymapText,
      info,
      drawerYaml: drawerYaml ?? '',
      sourceLabel: `fs:${handle.name}`,
      writable: true,
    }
  }

  async function ensurePermission(handle, request) {
    const opts = { mode: 'readwrite' }
    if ((await handle.queryPermission(opts)) === 'granted') return true
    if (!request) return false
    return (await handle.requestPermission(opts)) === 'granted'
  }

  return {
    name: 'filesystem',
    get label() {
      return dirHandle ? `fs:${dirHandle.name}` : 'filesystem'
    },
    writable: true,
    hasHandle() {
      return Boolean(dirHandle)
    },
    async checkSavedPermission() {
      if (!dirHandle) return 'none'
      return await dirHandle.queryPermission({ mode: 'readwrite' })
    },
    async openDirectory() {
      if (!isFileSystemAccessSupported()) {
        throw new Error('File System Access API disabled. Enable brave://flags/#file-system-access-api or use :copy / :download.')
      }
      const handle = await globalThis.showDirectoryPicker({ id: 'totem-zmk', mode: 'readwrite' })
      dirHandle = handle
      await saveDirectoryHandle(handle)
      return await resolveFiles(handle)
    },
    async reconnectSaved(request = true) {
      if (!dirHandle) dirHandle = await loadDirectoryHandle()
      if (!dirHandle) return null
      const ok = await ensurePermission(dirHandle, request)
      if (!ok) return null
      return await resolveFiles(dirHandle)
    },
    async load() {
      if (!dirHandle) return await this.openDirectory()
      const ok = await ensurePermission(dirHandle, true)
      if (!ok) throw new Error('Directory permission denied')
      return await resolveFiles(dirHandle)
    },
    async save(keymapText) {
      if (!dirHandle || !keymapHandle) {
        throw new Error('No local repo folder open. Press g o first.')
      }
      const ok = await ensurePermission(dirHandle, true)
      if (!ok) throw new Error('Write permission denied')
      const writable = await keymapHandle.createWritable()
      await writable.write(keymapText)
      await writable.close()
      return { saved: true }
    },
    diff(baseline, current) {
      return unifiedDiff(baseline, current)
    },
  }
}

export async function copyToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    await globalThis.navigator.clipboard.writeText(text)
    return true
  }
  return false
}

export function downloadFile(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const DRAFT_PREFIX = 'totem-editor:draft:'

export function draftKey(sourceLabel) {
  return `${DRAFT_PREFIX}${sourceLabel}`
}

export function saveDraft(sourceLabel, text) {
  try {
    globalThis.localStorage?.setItem(draftKey(sourceLabel), text)
  } catch {
    // Draft persistence is best-effort.
  }
}

export function loadDraft(sourceLabel) {
  try {
    return globalThis.localStorage?.getItem(draftKey(sourceLabel)) ?? null
  } catch {
    return null
  }
}

export function clearDraft(sourceLabel) {
  try {
    globalThis.localStorage?.removeItem(draftKey(sourceLabel))
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Adapter registry documenting where a future GitHubAppAdapter plugs in:
 * register 'github' returning { name, writable, load, save, diff, commit }.
 */
export function createAdapterRegistry() {
  const staticAdapter = createStaticFetchAdapter()
  const fsAdapter = createFileSystemAdapter(null, () => staticAdapter.load())
  return {
    static: staticAdapter,
    filesystem: fsAdapter,
  }
}
