import { Context } from '@temporalio/activity';
import { postBookingProgress, postBookingComplete } from '../services/api-clients/backend-client';
import { BookingCompletePayload, ProgressUpdatePayload } from '../types/booking';
import { logger } from '../utils/logger';

export async function progressUpdateActivity(update: ProgressUpdatePayload): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;
  const channel = update.product_type === 'flight' ? 'booking.flight' : 'booking';
  const log = logger(channel);
  log.info('progress_update', { workflowId, ...update });
  await postBookingProgress(update);
}

export async function notifyCompleteActivity(payload: BookingCompletePayload): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;
  const log = logger('booking');
  log.info('booking_complete', { workflowId, ...payload });
  await postBookingComplete(payload);
}
