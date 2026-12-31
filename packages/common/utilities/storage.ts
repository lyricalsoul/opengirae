const bucket = new Bun.S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION || "auto",
  bucket: process.env.S3_BUCKET!,
  accessKeyId: process.env.S3_ACCESS_KEY_ID!,
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
})

export async function uploadBytes(bytes: Uint8Array, keyPrefix: string, ext: string, contentType: string): Promise<string> {
  const key = `${keyPrefix}/${Bun.randomUUIDv7()}.${ext}`
  await bucket.write(key, bytes, { type: contentType })
  return `${process.env.S3_PUBLIC_URL}/${key}`
}

export async function deleteFile(url: string): Promise<void> {
  const root = `${process.env.S3_PUBLIC_URL}/`
  if (url.startsWith(root)) await bucket.delete(url.slice(root.length))
}

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", webm: "video/webm",
}

export function guessImageType(headerType: string | null, sourceUrl: string): { contentType: string, ext: string } {
  if (headerType?.startsWith("image/") || headerType?.startsWith("video/")) {
    return { contentType: headerType, ext: headerType.split("/")[1]!.split("+")[0]! }
  }

  const filename = sourceUrl.split(/[?#]/)[0]!.split("/").pop() ?? ""
  const urlExt = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : undefined
  const mime = urlExt ? EXT_MIME[urlExt] : undefined
  if (mime) return { contentType: mime, ext: urlExt! }

  return { contentType: headerType ?? "application/octet-stream", ext: "bin" }
}

export async function uploadFromUrl(sourceUrl: string, keyPrefix: string, isVideo?: boolean): Promise<string> {
  const res = await fetch(sourceUrl, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`uploadFromUrl: failed to fetch source (${res.status})`)

  const { contentType, ext } = isVideo ? { contentType: "video/mp4", ext: "mp4" } : guessImageType(res.headers.get("content-type"), sourceUrl)

  return uploadBytes(new Uint8Array(await res.arrayBuffer()), keyPrefix, ext, contentType)
}
