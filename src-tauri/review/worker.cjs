// One line per request/response on private pipes. No network listener or
// credentials from the user's regular browser profile.
'use strict'
const { chromium } = require('./runtime/playwright-core')
const { createInterface } = require('node:readline')
const { setTimeout: sleep } = require('node:timers/promises')
let browser
let idle
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
async function shutdown() {
  clearTimeout(idle)
  await browser?.close().catch(() => {})
  process.exit(0)
}
input.on('close', shutdown)

async function observe(context, { url, sample, budget }) {
  const page = await context.newPage()
  const start = Date.now()
  const deadline = start + 100000
  let response
  let failure
  let generation = 0
  const main = req => req.isNavigationRequest() && req.frame() === page.mainFrame()
  page.on('request', req => {
    if (main(req)) {
      generation++
      response = failure = undefined
    }
  })
  page.on('requestfailed', req => {
    if (main(req)) failure = req.failure()?.errorText
  })
  page.on('response', res => {
    if (main(res.request())) response = res
  })
  page.on('popup', popup => void popup.close().catch(() => {}))
  page.on('download', download => void download.cancel().catch(() => {}))
  page.on('dialog', dialog => void dialog.dismiss().catch(() => {}))
  await page.route('**/*', route => {
    const req = route.request()
    const target = new URL(req.url())
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        target.hostname.endsWith('.localhost') || (req.isNavigationRequest() && req.method() !== 'GET'))
      return route.abort()
    return route.continue()
  })
  try {
    await page.goto(url, { waitUntil: 'commit', timeout: deadline - start })
  } catch (err) {
    if (page.isClosed() || !browser.isConnected()) throw err
    if (!response && !failure && err.name === 'TimeoutError') return { error: 'loading' }
  }
  let previous
  const end = Math.min(deadline, Date.now() + budget)
  let since
  let appeared = false
  let lastGeneration
  let pending
  while (Date.now() < end) {
    if (page.isClosed() || !browser.isConnected()) throw Error('browser closed')
    if (failure && !response && failure !== 'net::ERR_ABORTED')
      return { error: failure, url: page.url() }
    if (response) {
      const seq = generation
      const current = page.url()
      const status = response.status()
      const headers = response.headers()
      // An intermediate redirect is never the final page.
      if (status >= 300 && status < 400) { await sleep(100); continue }
      const meta = { url: current, status, retry: headers['retry-after'] }
      if (status === 429 || headers['cf-mitigated'] === 'challenge')
        return { ...meta, challenge: headers['cf-mitigated'] === 'challenge' }
      const body = await page.evaluate(sample).catch(() => null)
      if (seq === generation && current === page.url() && body && typeof body.title === 'string') {
        if (lastGeneration !== seq) appeared = false
        lastGeneration = seq
        const key = JSON.stringify([seq, current, body.title.replace(/\d/g, ''), body.heading,
          Math.floor(Math.min(body.length, 2048) / 256), body.media, body.form, body.loading,
          body.markers?.length])
        if (previous !== key) {
          since = Date.now()
          previous = key
        }
        const prompt = /验证|驗證|verify|checking your browser|just a moment/i.test(body.prompt + body.title)
        const empty = !body.length && !body.media && !body.form
        pending = empty || body.loading ? { ...meta, body, appeared } : undefined
        if (!empty && !body.loading && Date.now() - since >= (prompt ? 3500 : 2000))
          return { ...meta, body, appeared }
        appeared ||= prompt
      } else previous = undefined
    }
    await sleep(500)
  }
  return pending && pending.url === page.url() && generation === lastGeneration ? pending : { error: 'loading' }
}

async function run(req) {
  if (!browser?.isConnected()) browser = await chromium.launch({
    channel: 'msedge', headless: true, timeout: 12000, chromiumSandbox: true,
  })
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' })
  try {
    return await observe(context, req)
  } finally {
    await context.close()
  }
}

async function loop() {
  for await (const line of input) {
    clearTimeout(idle)
    const req = JSON.parse(line)
    const result = await run(req).catch(() => ({ error: 'engine' }))
    const reply = JSON.stringify({ id: req.id, ...result })
    process.stdout.write((Buffer.byteLength(reply) < 262144 ? reply :
      JSON.stringify({ id: req.id, error: 'loading' })) + '\n')
    idle = setTimeout(shutdown, 45000)
  }
}
loop().catch(shutdown)
