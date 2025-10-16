import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, ListObjectsV2CommandOutput, _Object, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// Region precedence: AWS_REGION -> AWS_DEFAULT_REGION -> fallback
const REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
// Bucket precedence: product-agnostic AWS_BUCKET -> project-specific AWS_S3_BUCKET_BOOKINGS
const BUCKET = process.env.AWS_BUCKET || process.env.AWS_S3_BUCKET_BOOKINGS || '';
// SSE mode: 'none' (default), 'AES256', or 'aws:kms'
const SSE_MODE_RAW = (process.env.S3_SSE_MODE || 'none').toLowerCase();
const SSE_MODE: 'none' | 'AES256' | 'aws:kms' = SSE_MODE_RAW === 'aes256' ? 'AES256' : SSE_MODE_RAW === 'aws:kms' ? 'aws:kms' : 'none';
const KMS_KEY_ID_RAW = process.env.AWS_KMS_KEY_ID;
const KMS_KEY_ID = KMS_KEY_ID_RAW && KMS_KEY_ID_RAW.trim().length > 0 ? KMS_KEY_ID_RAW.trim() : undefined;

const s3 = new S3Client({ region: REGION });

export interface UploadParams {
  buffer: Buffer;
  key: string;
  contentType: string;
  metadata?: Record<string, string>;
  cacheControl?: string;
}

export async function deleteObject(key: string): Promise<void> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

export async function deleteOlderThan(prefix: string, days: number): Promise<void> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  let ContinuationToken: string | undefined = undefined;
  do {
    const listed: ListObjectsV2CommandOutput = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken }));
    const keys = (listed.Contents || [])
      .filter((o: _Object) => {
        const lm = o.LastModified?.getTime?.();
        return typeof lm === 'number' && lm < cutoff;
      })
      .map((o: _Object) => ({ Key: o.Key! }));
    if (keys.length) {
      await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys } }));
    }
    ContinuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (ContinuationToken);
}

export async function uploadBufferToS3(params: UploadParams): Promise<{ key: string }> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  const putParams: any = {
    Bucket: BUCKET,
    Key: params.key,
    Body: params.buffer,
    ContentType: params.contentType,
    Metadata: params.metadata,
    CacheControl: params.cacheControl,
  };
  if (SSE_MODE === 'AES256') {
    putParams.ServerSideEncryption = 'AES256';
  } else if (SSE_MODE === 'aws:kms') {
    putParams.ServerSideEncryption = 'aws:kms';
    if (KMS_KEY_ID) putParams.SSEKMSKeyId = KMS_KEY_ID;
  }
  const put = new PutObjectCommand(putParams);
  await s3.send(put);
  return { key: params.key };
}

export async function getPresignedUrl(key: string, expiresSeconds: number): Promise<string> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  const get = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  return await getSignedUrl(s3, get, { expiresIn: expiresSeconds });
}

export async function getObjectText(key: string): Promise<string> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  const get = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  const res: any = await s3.send(get);
  const body = res.Body;
  if (!body) throw new Error(`S3 object has no body: ${key}`);
  // Node.js SDK v3 stream to string
  const chunks: any[] = [];
  for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf-8');
}

export async function deletePrefix(prefix: string): Promise<void> {
  if (!BUCKET) throw new Error('AWS_S3_BUCKET_BOOKINGS is not configured');
  let ContinuationToken: string | undefined = undefined;
  do {
    const listed: ListObjectsV2CommandOutput = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken }));
    const keys = (listed.Contents || []).map((o: _Object) => ({ Key: o.Key! }));
    if (keys.length) {
      await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys } }));
    }
    ContinuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (ContinuationToken);
}
