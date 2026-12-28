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
  const h1 = body.querySelector('h1')
  const heading = h1 && visible(h1) ? h1.innerText.slice(0, 200) : ''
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
    challenge: !!document.querySelector('[id*="cf-chl-"],[id*="captcha" i],[class*="captcha" i],.cf-turnstile,iframe[src*="challenges.cloudflare.com"],script[src*="challenge-platform"]'),
    main: any('article,main,[role=main]', el => visible(el) && el.innerText.trim().length >= 100),
    links: body.querySelectorAll('a[href]').length
  }
})()
