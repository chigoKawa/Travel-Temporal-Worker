import * as wf from "@temporalio/workflow";
import type * as activities from "../activities";
import { FlightSearchCredentials } from "../validators/flight-search-validator";
import { proxyActivities } from "@temporalio/workflow";
import { UnifiedFlightOffer } from "../types/unified";
import { BookingPayload, FinalBookingStatus, BookingItemStatus } from "../types/booking";

// const { searchAmadeusFlightOffers } = wf.proxyActivities<typeof activities>({
//   startToCloseTimeout: '5 minute',
// });

const { searchAmadeusFlightOffers, enrichFlightOffersActivity, convertPricesActivity, storeAndNotifyActivity, cleanupFlightResultsActivity, progressUpdateActivity, notifyCompleteActivity, bookAmadeusFlightActivity, generateVoucherActivity, uploadBufferToS3Activity, sendBookingEmailActivity } = proxyActivities<typeof activities>({
  retry: {
    initialInterval: "1 second",
    maximumInterval: "1 minute",
    backoffCoefficient: 2,
    maximumAttempts: 500,
    nonRetryableErrorTypes: ["InvalidAccountError", "InsufficientFundsError"],
  },
  startToCloseTimeout: "1 minute",
});

export async function searchVendorsWorkflow(
  args: FlightSearchCredentials
): Promise<void> {
  console.log("Workflow started with validated args: ", args);

  // Now returns UnifiedFlightOffer[] (transform done inside activity)
  const unifiedOffers: UnifiedFlightOffer[] = await searchAmadeusFlightOffers(args);

  // Process in chunks to keep activity payloads under server limits
  const chunks = chunkBySize(unifiedOffers, 100, 700_000); // max 100 items or ~700KB JSON per chunk

  if (!chunks.length) {
    // Use activity to perform side effects (HTTP) outside workflow sandbox
    await storeAndNotifyActivity({ offers: [] });
    return;
  }

  for (const [idx, chunk] of chunks.entries()) {
    console.log(`Processing chunk ${idx + 1}/${chunks.length} with ${chunk.length} offers`);
    const enriched = await enrichFlightOffersActivity(chunk);
    const converted = await convertPricesActivity(enriched, args.userCurrency);
    await storeAndNotifyActivity({ offers: converted });
  }

  // Wait for 2 hours before cleaning up the results
  console.log(`[${wf.workflowInfo().workflowId}] Search complete. Sleeping for 30 minutes before cleanup.`);
  await wf.sleep('30 minutes');

  // Trigger the cleanup activity
  await cleanupFlightResultsActivity();

  console.log(`[${wf.workflowInfo().workflowId}] Cleanup complete. Workflow finished.`);
}

// --- Booking Workflow ---
export async function bookingWorkflow(booking: BookingPayload): Promise<void> {
  const wid = wf.workflowInfo().workflowId;
  console.log(`[${wid}] Booking started for bookingId=${booking.id}, items=${booking.items.length}`);

  // Process items sequentially for determinism; can parallelize later with Promise.all if desired
  const itemResults: BookingItemStatus[] = [];

  for (const item of booking.items) {
    // Validate required fields
    if (!item.vendor_name || !item.product_type || item.product_type !== 'flight') {
      await progressUpdateActivity({
        bookingId: booking.id,
        itemId: item.id,
        product_type: (item as any).product_type || 'unknown',
        status: 'failed',
        message: 'Unsupported or missing vendor/product_type for v1',
      });
      itemResults.push('failed');
      continue;
    }

    // Start progress
    await progressUpdateActivity({
      bookingId: booking.id,
      itemId: item.id,
      product_type: item.product_type,
      status: 'in_progress',
    });

    // Route by vendor (v1 supports amadeus only)
    if (item.vendor_name === 'amadeus') {
      const result = await bookAmadeusFlightActivity({ booking, item });
      if (result.status === 'confirmed') {
        await progressUpdateActivity({
          bookingId: booking.id,
          itemId: item.id,
          product_type: item.product_type,
          status: 'confirmed',
          vendor_reference: result.vendor_reference ?? undefined,
          message: result.message,
        });
        // Post-booking: voucher generate -> upload -> email (best-effort; errors do not change item status)
        try {
          const { base64 } = await generateVoucherActivity({ booking, item, vendor_reference: result.vendor_reference });
          // Build a relative key only; activities will prepend S3_BASE_PREFIX from env
          const key = `bookings/flights/${booking.id}/${item.id}/voucher.pdf`;
          const { s3Key } = await uploadBufferToS3Activity({ bufferBase64: base64, key, contentType: 'application/pdf' });
          // attempt email if we can detect an email
          const email = (booking as any)?.contact_info?.details?.email || (booking as any)?.contact_info?.email;
          if (email) {
            await sendBookingEmailActivity({ to: String(email), booking, item, voucherKey: s3Key });
          }
        } catch (e) {
          // Swallow voucher/email errors; already confirmed booking
          console.log(`[${wf.workflowInfo().workflowId}] Post-booking steps failed for bookingId=${booking.id}, itemId=${item.id}:`, String(e));
        }
        itemResults.push('confirmed');
      } else {
        await progressUpdateActivity({
          bookingId: booking.id,
          itemId: item.id,
          product_type: item.product_type,
          status: 'failed',
          message: result.message,
        });
        itemResults.push('failed');
      }
    } else {
      await progressUpdateActivity({
        bookingId: booking.id,
        itemId: item.id,
        product_type: item.product_type,
        status: 'failed',
        message: `Vendor ${item.vendor_name} not implemented in v1`,
      });
      itemResults.push('failed');
    }
  }

  // Compute final status
  const confirmedCount = itemResults.filter((s) => s === 'confirmed').length;
  const failedCount = itemResults.filter((s) => s === 'failed').length;
  let finalStatus: FinalBookingStatus;
  if (confirmedCount === itemResults.length && itemResults.length > 0) finalStatus = 'confirmed';
  else if (confirmedCount > 0 && failedCount > 0) finalStatus = 'partially_confirmed';
  else finalStatus = 'failed';

  await notifyCompleteActivity({ bookingId: booking.id, finalStatus });

  console.log(`[${wid}] Booking completed for bookingId=${booking.id} with finalStatus=${finalStatus}`);
}

// --- Post-payment Workflow ---
// Triggered by backend after successful payment verification. Best-effort.
export async function postPaymentWorkflow(booking: BookingPayload): Promise<void> {
  const wid = wf.workflowInfo().workflowId;
  console.log(`[${wid}] Post-payment workflow started for bookingId=${booking.id}`);

  for (const item of booking.items) {
    if (item.product_type !== 'flight') continue;
    try {
      const { base64 } = await generateVoucherActivity({ booking, item, vendor_reference: (item as any)?.vendor_reference });
      const key = `bookings/flights/${booking.id}/${item.id}/voucher.pdf`;
      const { s3Key } = await uploadBufferToS3Activity({ bufferBase64: base64, key, contentType: 'application/pdf' });
      const email = (booking as any)?.contact_info?.details?.email || (booking as any)?.contact_info?.email;
      if (email) {
        await sendBookingEmailActivity({ to: String(email), booking, item, voucherKey: s3Key });
      }
    } catch (e) {
      console.log(`[${wid}] Post-payment steps failed for bookingId=${booking.id}, itemId=${item.id}:`, String(e));
    }
  }

  try {
    await cleanupFlightResultsActivity();
  } catch (e) {
    console.log(`[${wid}] Cleanup after payment failed (non-fatal):`, String(e));
  }

  console.log(`[${wid}] Post-payment workflow finished for bookingId=${booking.id}`);
}

// Deterministic helpers (workflow-safe)
function chunkBySize(items: UnifiedFlightOffer[], maxCount: number, maxJsonBytes: number): UnifiedFlightOffer[][] {
  const chunks: UnifiedFlightOffer[][] = [];
  let current: UnifiedFlightOffer[] = [];
  let currentSize = 0;
  for (const item of items) {
    const itemSize = estimateJsonSize(item);
    // If adding this item exceeds thresholds, flush current
    if (current.length > 0 && (current.length + 1 > maxCount || currentSize + itemSize > maxJsonBytes)) {
      chunks.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(item);
    currentSize += itemSize;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function estimateJsonSize(obj: unknown): number {
  // Simple deterministic estimate based on JSON string length in bytes (UTF-8)
  const s = JSON.stringify(obj);
  // Count bytes (UTF-8): for ASCII this equals length; for safety, approximate by using code units
  // To keep workflow code simple and deterministic, we use a conservative multiplier for non-ASCII
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
  }
  return bytes;
}
