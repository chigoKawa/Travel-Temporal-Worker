import { Context } from '@temporalio/activity';
import { logger } from '../utils/logger';
import { sendMail } from '../services/email/mailer';
import { getPresignedUrl } from '../services/storage/s3';
import { BookingPayload, BookingItem } from '../types/booking';

interface SendArgs {
  to: string;
  booking: BookingPayload;
  item: BookingItem;
  voucherKey: string;
}

export async function sendBookingEmailActivity(args: SendArgs): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;
  const log = logger('booking.notification');
  const url = await getPresignedUrl(args.voucherKey, Number(process.env.VOUCHER_SIGNED_URL_TTL_SECONDS || 86400));

  const subject = `Your booking ${args.booking.reference || args.booking.id} voucher`;
  const html = `
    <p>Dear customer,</p>
    <p>Your booking is confirmed. You can download your voucher here:</p>
    <p><a href="${url}" target="_blank" rel="noopener">Download voucher (PDF)</a></p>
    <p>Booking: ${args.booking.reference || args.booking.id} | Item: ${args.item.id}</p>
  `;

  await sendMail({
    to: args.to,
    subject,
    html,
    idempotencyKey: `booking-${args.booking.id}-item-${args.item.id}`,
  });

  log.info('email_sent', { workflowId, bookingId: args.booking.id, itemId: args.item.id });
}
