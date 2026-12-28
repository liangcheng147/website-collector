// Evaluated in an isolated review window. Do not collect cookies, input values or full HTML.
(() => {
  const body = document.body
  if (!body || document.readyState !== 'complete') return null
  const visible = el => {
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.opacity !== '0'
  }
  const any = (selector, predicate = visible) =>
    Array.from(body.querySelectorAll(selector)).slice(0, 80).some(predicate)
  const text = body.innerText.trim().replace(/\s+/g, ' ')
  const title = document.title.slice(0, 200)
  const heading = [...body.querySelectorAll('h1')].find(visible)?.innerText.slice(0, 200) || ''
  const modal = [...body.querySelectorAll('[aria-modal=true],dialog[open]')].find(visible)
  const scope = modal || body
  const read = (selector, extract) => [...scope.querySelectorAll(selector)].slice(0, 48)
    .filter(visible).map(el => extract(el).slice(0, 160)).join(' ').slice(0, 960)
  const headings = read('h1,h2,h3,[role=heading]', el => el.innerText || '')
  const labels = read('button,[role=button],[role=slider],[aria-label],iframe[title]', el =>
    [el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText].filter(Boolean).join(' '))
  const markers = []
  const candidates = document.querySelectorAll('script,iframe,[id],[class],[role=slider]')
  for (const el of candidates) {
    const script = el.tagName === 'SCRIPT'
    const path = (script || el.tagName === 'IFRAME') && typeof el.src === 'string' ? el.src.split(/[?#]/, 1)[0].slice(0, 256) : ''
    const key = script ? path || (/window\._cf_chl_opt|\/cdn-cgi\/challenge-platform\//.test(el.textContent.slice(0, 4096)) ? 'challenge-platform' : '')
      : [el.id, el.getAttribute('class'), path, 'role=' + el.getAttribute('role')].join(' ').slice(0, 512)
    if (!/captcha|turnstile|cf-chl-|challenge-|cloudflare|geetest|yidun|slider|dun\.163|cstaticdun|nc[_-]|__jsl|alicdn|gt_/i.test(key)) continue
    if (!script && (!scope.contains(el) || !visible(el) || el.closest('[aria-hidden=true],[hidden]'))) continue
    const local = !!el.closest('footer,aside') || !!el.closest('form')?.querySelector('textarea,input[type=email i],input[type=password i],input[autocomplete=username]')
    markers.push({ key, script, local, overlay: !script && !!modal })
    if (markers.length >= 32) break
  }
  const media = any('img,video,audio,svg,canvas,iframe', el => {
    if (!visible(el) || (el.tagName === 'IMG' && !el.naturalWidth)) return false
    return el.clientWidth >= 48 && el.clientHeight >= 24
  })
  const form = any('input:not([type=hidden]), textarea, select, button')
  const loading = /^(loading|please wait|加载中|正在加载|请稍候)[. …]*$/i.test(text) ||
    (text.length < 80 && any('[aria-busy=true], progress:not([value])'))
  return {
    title, heading, text: text.slice(0, 320), length: text.length, media, form, loading,
    password: any('input[type=password]'),
    headings, labels, markers, article: any('article'),
    prompt: (modal ? modal.innerText : text).slice(0, 1024),
    main: any('article,main,[role=main]', el => visible(el) && el.innerText.trim().length >= 100),
    links: body.querySelectorAll('a[href]').length
  }
})()
