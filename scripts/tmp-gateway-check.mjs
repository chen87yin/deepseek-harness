const [port = '9222', expression = 'document.body.innerText'] = process.argv.slice(2)
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json())
const targetUrl = process.env.DSH_UI_TARGET
const target = port === '9230'
  ? targets[0]
  : targets.find(entry => entry.type === 'page'
    && (targetUrl === undefined ? entry.url === 'dsh-app://app/' : entry.url.includes(targetUrl)))
if (target === undefined) throw new Error('target not found')

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

const result = await new Promise((resolve, reject) => {
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.id !== 1) return
    if (message.error !== undefined) reject(new Error(message.error.message))
    else resolve(message.result)
  })
  socket.send(JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression, awaitPromise: true, returnByValue: true },
  }))
})
console.log(JSON.stringify(result, null, 2))
socket.close()
