import http from 'node:http'

const upstreamHost = '172.16.1.110'
const upstreamPort = 8080

http.createServer((request, response) => {
  const upstream = http.request({
    host: upstreamHost,
    port: upstreamPort,
    method: request.method,
    path: request.url,
    headers: { ...request.headers, host: `${upstreamHost}:${String(upstreamPort)}` },
  }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
    upstreamResponse.pipe(response)
  })
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('OIDC upstream unavailable')
  })
  request.pipe(upstream)
}).listen(8080, '127.0.0.1')
