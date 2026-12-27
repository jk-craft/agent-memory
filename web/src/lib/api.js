function getCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
}

function setCsrfToken(token) {
  const meta = document.querySelector('meta[name="csrf-token"]')
  if (meta && token) meta.setAttribute('content', token)
}

async function refreshCsrfToken() {
  const res = await fetch('/', { method: 'GET', cache: 'no-store' })
  if (!res.ok) return null
  const html = await res.text()
  const match = html.match(/<meta\s+name="csrf-token"\s+content="([a-f0-9]{64})"\s*\/?>/i)
  if (!match) return null
  setCsrfToken(match[1])
  return match[1]
}

export async function apiFetch(url, body, _retried = false) {
  const opts = body === undefined
    ? { method: 'GET', cache: 'no-store' }
    : {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': getCsrfToken(),
        },
        body: JSON.stringify(body),
      }
  const res = await fetch(url, opts)
  const data = await res.json()
  if (res.status === 403 && body !== undefined && !_retried && (data.code === 'CSRF_MISMATCH' || /csrf/i.test(data.error || ''))) {
    const fresh = await refreshCsrfToken()
    if (fresh) return apiFetch(url, body, true)
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}
