import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/** Where uploaded covers and book files are kept. */
export interface FileStorage {
  /** "neon", "s3" or "memory", shown in the admin portal. */
  readonly kind: string
  /** The bucket, or a note on where files go. */
  readonly location: string
  put(key: string, data: Uint8Array, contentType: string): Promise<void>
  get(key: string): Promise<Uint8Array | null>
  delete(key: string): Promise<void>
  /** A short-lived link straight to the file, or null when this storage can't make one. */
  presignedUrl(key: string, downloadName: string | null, contentType: string, ttlSeconds: number): Promise<string | null>
}

/** The file name part of a Content-Disposition header that downloads under the file's own name. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, "'")
  const encoded = encodeURIComponent(name)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/** Neon Object Storage, or any S3-compatible service (AWS S3, Cloudflare R2, MinIO). */
export class S3Storage implements FileStorage {
  readonly kind: string
  readonly location: string
  private readonly client: S3Client

  constructor(private readonly bucket: string, opts: {
    kind: string
    region?: string
    endpoint?: string
    accessKeyId?: string
    secretAccessKey?: string
    pathStyle?: boolean
  }) {
    this.kind = opts.kind
    this.location = bucket
    this.client = new S3Client({
      region: opts.region || 'us-east-1',
      endpoint: opts.endpoint || undefined,
      forcePathStyle: opts.pathStyle ?? Boolean(opts.endpoint),
      requestChecksumCalculation: 'WHEN_REQUIRED',
      credentials: opts.accessKeyId && opts.secretAccessKey
        ? { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey }
        : undefined,
    })
  }

  async put(key: string, data: Uint8Array, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: contentType }))
  }

  async get(key: string) {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
      return res.Body ? await res.Body.transformToByteArray() : null
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') return null
      throw e
    }
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }

  async presignedUrl(key: string, downloadName: string | null, contentType: string, ttlSeconds: number) {
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: contentType,
      ResponseContentDisposition: downloadName ? attachment(downloadName) : undefined,
    })
    return getSignedUrl(this.client, cmd, { expiresIn: ttlSeconds })
  }
}

/** Keeps files in memory. For tests and for trying the server on a computer; files go when it stops. */
export class MemoryStorage implements FileStorage {
  readonly kind = 'memory'
  readonly location = 'In memory (files are lost when the server stops)'
  readonly files = new Map<string, { data: Uint8Array; type: string }>()

  async put(key: string, data: Uint8Array, type: string) {
    this.files.set(key, { data, type })
  }
  async get(key: string) {
    return this.files.get(key)?.data ?? null
  }
  async delete(key: string) {
    this.files.delete(key)
  }
  async presignedUrl() {
    return null
  }
}

/**
 * Picks the storage from the environment: S3_BUCKET for an S3 service of your own, otherwise the Neon
 * bucket whose AWS_* credentials Neon adds to the function, otherwise memory.
 */
export function storageFromEnv(env: NodeJS.ProcessEnv): FileStorage {
  if (env.S3_BUCKET) {
    return new S3Storage(env.S3_BUCKET, {
      kind: 's3',
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      pathStyle: env.S3_PATH_STYLE === 'true' ? true : undefined,
    })
  }
  if (env.AWS_ENDPOINT_URL_S3 && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    return new S3Storage(env.FILES_BUCKET || 'shelfwise-files', {
      kind: 'neon',
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL_S3,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      pathStyle: true,
    })
  }
  return new MemoryStorage()
}
