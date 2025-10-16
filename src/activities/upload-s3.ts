import { Context } from '@temporalio/activity';
import { logger } from '../utils/logger';
import { uploadBufferToS3, getPresignedUrl } from '../services/storage/s3';

interface UploadArgs {
  bufferBase64: string;
  key: string;
  contentType: string;
}

interface UploadResult {
  s3Key: string;
  url: string;
}

export async function uploadBufferToS3Activity(args: UploadArgs): Promise<UploadResult> {
  const { workflowId } = Context.current().info.workflowExecution;
  const log = logger('booking.voucher');
  const ttl = Number(process.env.VOUCHER_SIGNED_URL_TTL_SECONDS || 86400);
  const basePrefix = (process.env.S3_BASE_PREFIX || '').replace(/^\/+|\/+$/g, '');
  const finalKey = basePrefix ? `${basePrefix}/${args.key}` : args.key;

  const buffer = Buffer.from(args.bufferBase64, 'base64');
  log.info('s3_upload_start', { workflowId, key: finalKey, size: buffer.length });
  await uploadBufferToS3({ buffer, key: finalKey, contentType: args.contentType, cacheControl: 'private, max-age=0, no-store' });
  const url = await getPresignedUrl(finalKey, ttl);
  log.info('s3_upload_done', { workflowId, key: finalKey });
  return { s3Key: finalKey, url };
}
