import { Context } from '@temporalio/activity';
import { logger } from '../utils/logger';
import { deletePrefix } from '../services/storage/s3';

interface CleanupArgs {
  prefix: string; // without base prefix; this activity will prepend S3_BASE_PREFIX if present
}

export async function cleanupS3PrefixActivity({ prefix }: CleanupArgs): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;
  const log = logger('search.cleanup');
  const basePrefix = (process.env.S3_BASE_PREFIX || '').replace(/^\/+|\/+$/g, '');
  const finalPrefix = basePrefix ? `${basePrefix}/${prefix.replace(/^\/+/, '')}` : prefix.replace(/^\/+/, '');
  log.info('s3_cleanup_start', { workflowId, prefix: finalPrefix });
  await deletePrefix(finalPrefix);
  log.info('s3_cleanup_done', { workflowId, prefix: finalPrefix });
}
