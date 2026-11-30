// 等价于 docker/nginx.conf 的静态服务：用于本机无 Docker 时对 dist/ 做冒烟实测。
// 行为与容器内 nginx 一致：
//   GET /healthz        → 200 "ok"（Compose healthcheck 同源）
//   GET /assets/*       → 静态文件，带 immutable 缓存头
//   其余路径            → 文件存在则返回，否则 SPA 回退到 index.html
// 用法：node scripts/serve-dist.mjs [端口]   （默认 8080，与 docker-compose 映射一致）
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number(process.argv[2]) || 8080

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
}

const server = createServer(async (req, res) => {
  let path = '/'
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '')
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' })
    res.end('bad request')
    return
  }
  if (path === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end('ok')
    return
  }
  const tryFiles = path.startsWith('/assets/')
    ? [join(root, path)]
    : [join(root, path), join(root, path, 'index.html'), join(root, 'index.html')]
  for (const file of tryFiles) {
    try {
      const body = await readFile(file)
      const headers = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }
      if (path.startsWith('/assets/')) headers['Cache-Control'] = 'public, immutable'
      res.writeHead(200, headers)
      res.end(body)
      return
    } catch {
      // 继续尝试下一个候选路径
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('not found')
})

server.listen(port, () => {
  console.log(`serving ${root} on http://127.0.0.1:${port} (nginx.conf 等价冒烟)`)
})
