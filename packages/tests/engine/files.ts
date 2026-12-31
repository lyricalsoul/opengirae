import { mkdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

const FOLDER = join(tmpdir(), 'girae-files')
mkdirSync(FOLDER, { recursive: true })

const local = (name: string) => Bun.file(join(FOLDER, basename(name)))

export async function saveFile(name: string, req: Request): Promise<number> {
  return Bun.write(local(name), await req.arrayBuffer())
}

// stands in for the s3 bucket: takes the PUTs of Bun.S3Client and serves the files back
export async function handleFiles(req: Request): Promise<Response> {
  const { pathname } = new URL(req.url)
  if (req.method === 'PUT') {
    await saveFile(pathname, req)
    return new Response(null, { headers: { etag: '"local"' } })
  }
  if (req.method === 'DELETE') {
    rmSync(join(FOLDER, basename(pathname)), { force: true })
    return new Response(null, { status: 204 })
  }
  const file = local(pathname)
  if (!await file.exists()) return new Response(null, { status: 404 })
  const type = /^(image\/(png|jpeg|webp|gif)|video\/|audio\/)/.test(file.type) ? file.type : 'application/octet-stream'
  return new Response(file, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff' } })
}
