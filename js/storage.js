// Workspace persistence (localStorage), URL sharing (deflate-raw / base64url), and file download helpers

const STORAGE_KEY = 'pylab_studio_state_v1';

export function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.files || Object.keys(parsed.files).length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveState(state) {
  try {
    const payload = {
      files: state.files,
      activeFile: state.activeFile,
      openTabs: state.openTabs,
      theme: state.theme,
      fontSize: state.fontSize,
      layout: state.layout,
      wordWrap: state.wordWrap,
      lang: state.lang,
      splitRatio: state.splitRatio,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function uint8ToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function encodeShareHash(files, activeFile) {
  const json = JSON.stringify({ f: files, a: activeFile });
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      return `#z=${uint8ToBase64Url(compressed)}`;
    } catch {
      // Fallback to raw base64url
    }
  }
  return `#c=${uint8ToBase64Url(rawBytes)}`;
}

export async function decodeShareHash(hash) {
  if (!hash || (!hash.startsWith('#z=') && !hash.startsWith('#c='))) return null;
  try {
    const isCompressed = hash.startsWith('#z=');
    const payload = hash.slice(3);
    const bytes = base64UrlToUint8(payload);

    let jsonStr;
    if (isCompressed && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const decompressed = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      jsonStr = new TextDecoder().decode(decompressed);
    } else {
      jsonStr = new TextDecoder().decode(bytes);
    }

    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed.f !== 'object' || Object.keys(parsed.f).length === 0) {
      return null;
    }
    return {
      files: parsed.f,
      activeFile: parsed.a && parsed.f[parsed.a] ? parsed.a : Object.keys(parsed.f)[0]
    };
  } catch {
    return null;
  }
}

export function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(filename, dataUrl) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
