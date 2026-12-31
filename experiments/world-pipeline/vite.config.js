import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const GENERATED_DIR = path.resolve(__dirname, 'generated/ams')

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
}

function serveGenerated() {
  const middleware = (req, res, next) => {
    if (!req.url || !req.url.startsWith('/ams-blender/')) return next()
    const rel = req.url.slice('/ams-blender/'.length).split('?')[0]
    const safe = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '')
    const full = path.join(GENERATED_DIR, safe)
    if (!full.startsWith(GENERATED_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.statusCode = 404
      res.end('Not found')
      return
    }
    res.setHeader('Content-Type', MIME[path.extname(full)] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-cache')
    fs.createReadStream(full).pipe(res)
  }
  return {
    name: 'serve-generated-ams-blender',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

export default defineConfig({
  plugins: [serveGenerated()],
  server: {
    port: 5199,
    strictPort: true,
  },
})
