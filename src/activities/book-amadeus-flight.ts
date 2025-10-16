import { Context } from '@temporalio/activity';
import Decimal from 'decimal.js';
import { fetchConversionRate } from '../services/api-clients/backend-client';
import { BookingItem, BookingPayload } from '../types/booking';
import { FlightOffer as AmadeusFlightOffer } from '../types/amadeus';
import { logger } from '../utils/logger';
import { priceFlightOffer, createFlightOrder } from '../services/amadeus';
import { getObjectText } from '../services/storage/s3';

interface BookAmadeusArgs {
  booking: BookingPayload; // needed for currency, travelers, contacts
  item: BookingItem; // product_type = 'flight', vendor_name = 'amadeus'
}

interface BookAmadeusResult {
  status: 'confirmed' | 'failed';
  vendor_reference?: string;
  message?: string;
  repricedTotal?: string; // in booking currency
}

// Map booking travelers/contacts as-is (light touch). In future, add stronger mapping/validation here if needed.

async function ensureCurrency(total: string, from: string, to: string): Promise<string> {
  if (from === to) return total;
  const { rate } = await fetchConversionRate(from, to);
  return new Decimal(total).times(new Decimal(rate)).toFixed(2);
}

export async function bookAmadeusFlightActivity(args: BookAmadeusArgs): Promise<BookAmadeusResult> {
  const { workflowId } = Context.current().info.workflowExecution;
  const { item } = args;
  const bookingCurrency = args.booking.currency;
  const log = logger('booking.flight');

  try {
    log.info('amadeus_book_start', { workflowId, bookingId: args.booking.id, itemId: item.id });
    const rawData: any = item.data as any;
    const embeddedOffer: AmadeusFlightOffer = (rawData && typeof rawData === 'object' && 'data' in rawData && rawData.data?.price)
      ? (log.debug('detected_vendor_wrapper', { workflowId, itemId: item.id }), rawData.data as AmadeusFlightOffer)
      : (rawData as AmadeusFlightOffer);

    // Attempt to fetch raw JSON from S3
    // 1) Prefer explicit rawKey from payload (already includes any base prefix)
    // 2) Else derive deterministic key: searches/{workflowId}/offers/{vendor}/{offerId}.json (prepend S3_BASE_PREFIX if set)
    let offer: AmadeusFlightOffer = embeddedOffer;
    try {
      const explicitKey: string | undefined = (rawData as any)?.rawKey;
      if (explicitKey) {
        const json = await getObjectText(explicitKey);
        const parsed = JSON.parse(json);
        if (parsed?.price?.total && parsed?.price?.currency) {
          offer = parsed as AmadeusFlightOffer;
          log.debug('using_raw_offer_from_s3', { workflowId, itemId: item.id, key: explicitKey });
        }
      } else {
        const vendor = item.vendor_name; // 'amadeus'
        const offerId = embeddedOffer?.id || rawData?.id;
        if (vendor && offerId) {
          const basePrefix = (process.env.S3_BASE_PREFIX || '').replace(/^\/+|\/+$/g, '');
          const keyNoBase = `searches/${workflowId}/offers/${vendor}/${offerId}.json`;
          const s3Key = basePrefix ? `${basePrefix}/${keyNoBase}` : keyNoBase;
          const json = await getObjectText(s3Key);
          const parsed = JSON.parse(json);
          if (parsed?.price?.total && parsed?.price?.currency) {
            offer = parsed as AmadeusFlightOffer;
            log.debug('using_raw_offer_from_s3', { workflowId, itemId: item.id, key: s3Key });
          }
        }
      }
    } catch (e) {
      // Non-fatal; fall back to embedded offer
      log.debug('raw_offer_s3_fetch_failed', { workflowId, itemId: item.id, error: (e as any)?.message || String(e) });
    }
    // Inject associatedAdultId into HELD_INFANT pricing if missing
    try {
      const byId: Record<string, string | undefined> = Object.fromEntries(
        (args.booking.travelers || []).map((t) => [String(t.id), (t as any).associatedAdultId])
      );
      if (Array.isArray((offer as any).travelerPricings)) {
        for (const tp of (offer as any).travelerPricings) {
          const type = tp?.travelerType;
          if ((type === 'HELD_INFANT' || type === 'INFANT') && !tp.associatedAdultId) {
            const aid = byId[String(tp.travelerId)];
            if (aid) tp.associatedAdultId = String(aid);
          }
        }
      }
    } catch {}

    if (!offer?.price?.total || !offer?.price?.currency) {
      log.warn('invalid_offer_missing_price', { workflowId, itemId: item.id });
      return { status: 'failed', message: 'Invalid flight offer: missing price' };
    }

    // 1) Reprice with Amadeus Pricing API
    const repriced = await priceFlightOffer(offer);
    log.debug('repriced_offer_obtained', { workflowId, itemId: item.id });

    // 2) Compare prices with thresholds
    const originalTotalInBooking = await ensureCurrency(offer.price.total, offer.price.currency, bookingCurrency);
    const newTotalInBooking = await ensureCurrency(repriced.price.total, repriced.price.currency, bookingCurrency);

    const original = new Decimal(originalTotalInBooking);
    const updated = new Decimal(newTotalInBooking);
    const delta = updated.minus(original);
    const deltaAbsMinor = delta.times(100).abs(); // assuming 2 decimals
    const pct = original.gt(0) ? delta.div(original).times(100).abs() : new Decimal(0);
    const pctThreshold = new Decimal(process.env.BOOKING_PRICE_CHANGE_PCT || '5');
    const absMinorThreshold = new Decimal(process.env.BOOKING_PRICE_CHANGE_ABS_MINOR || '2000');

    const drastic = pct.greaterThan(pctThreshold) || deltaAbsMinor.greaterThan(absMinorThreshold);

    log.info('price_compare', {
      workflowId,
      itemId: item.id,
      original: original.toFixed(2),
      updated: updated.toFixed(2),
      pct: pct.toFixed(2),
      delta: delta.toFixed(2),
      currency: bookingCurrency,
      pctThreshold: pctThreshold.toString(),
      absMinorThreshold: absMinorThreshold.toString(),
    });

    if (drastic && delta.gt(0)) {
      log.warn('price_change_drastic', { workflowId, itemId: item.id });
      return {
        status: 'failed',
        message: `PRICE_CHANGED: ${original.toFixed(2)} -> ${updated.toFixed(2)} ${bookingCurrency} (+${pct.toFixed(2)}%, +${delta.toFixed(2)})`,
        repricedTotal: updated.toFixed(2),
      };
    }

    // 3) Create order (PNR) via Amadeus Orders API
    let travelers = args.booking.travelers || [];
    let contacts = args.booking.contacts || undefined;
    // Fallback: build travelers from contact_info.travelers if not provided at booking root
    if (!travelers.length) {
      try {
        const ciTrav: any[] = (args.booking as any)?.contact_info?.travelers;
        const tps: any[] = Array.isArray((offer as any)?.travelerPricings) ? (offer as any).travelerPricings : [];
        if (Array.isArray(ciTrav) && ciTrav.length && tps.length) {
          // Determine an adult id to associate infants to
          const firstAdultTp = tps.find((tp) => tp?.travelerType === 'ADULT');
          const defaultAdultId = firstAdultTp?.travelerId ? String(firstAdultTp.travelerId) : undefined;
          travelers = tps.map((tp, idx) => {
            const src = ciTrav[idx] || {};
            const genderRaw = (src.gender || '').toString().toUpperCase();
            const gender = genderRaw === 'M' ? 'MALE' : genderRaw === 'F' ? 'FEMALE' : 'UNSPECIFIED';
            const tr: any = {
              id: String(tp.travelerId),
              name: { firstName: String(src.first_name || src.firstName || `Traveler${idx + 1}`), lastName: String(src.last_name || src.lastName || 'Guest') },
              dateOfBirth: String(src.dob || src.dateOfBirth || ''),
              gender,
            };
            if ((tp.travelerType === 'HELD_INFANT' || tp.travelerType === 'INFANT') && defaultAdultId) {
              tr.associatedAdultId = defaultAdultId;
            }
            return tr;
          });
          log.warn('rebuilt_travelers_from_contact_info', { workflowId, itemId: item.id });
        }
      } catch {}
    }
    if (!travelers.length) {
      log.warn('missing_travelers_for_order', { workflowId, itemId: item.id });
      return { status: 'failed', message: 'Missing travelers required for Amadeus order' };
    }

    // Build fallback contact if none provided
    if (!contacts || !contacts.length) {
      try {
        const details: any = (args.booking as any)?.contact_info?.details;
        if (details && (details.email || details.phone)) {
          contacts = [
            {
              emailAddress: details.email || undefined,
              phones: details.phone
                ? [
                    {
                      deviceType: 'MOBILE',
                      number: String(details.phone),
                    },
                  ]
                : undefined,
            },
          ];
          log.warn('rebuilt_contacts_from_contact_info', { workflowId, itemId: item.id });
        }
      } catch {}
    }

    const order = await createFlightOrder({ flightOffer: repriced, travelers, contacts });
    const pnr = order.pnr || order.orderId;
    log.info('order_created', { workflowId, itemId: item.id, vendor_reference: pnr });

    return {
      status: 'confirmed',
      vendor_reference: pnr,
      repricedTotal: updated.toFixed(2),
      message: delta.isZero() ? undefined : `Repriced from ${original.toFixed(2)} to ${updated.toFixed(2)} ${bookingCurrency}`,
    };
  } catch (err: any) {
    log.error('amadeus_book_failed', { workflowId, itemId: item.id, error: err?.message || String(err) });
    return { status: 'failed', message: 'Amadeus booking failed' };
  }
}
