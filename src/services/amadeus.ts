import axios from 'axios';
import { AmadeusFlightOfferResponse, FlightOffer } from '../types/amadeus';
import { Traveler, BookingContact } from '../types/booking';
import { FlightSearchCredentials } from '../validators/flight-search-validator';

const AMADEUS_BASE_URL =
  process.env.AMADEUS_ENV === 'production'
    ? 'https://api.amadeus.com'
    : 'https://test.api.amadeus.com';

let accessToken: string | null = null;
let tokenExpiresAt: number | null = null;

async function authenticate(): Promise<string> {
  if (accessToken && tokenExpiresAt && Date.now() < tokenExpiresAt) {
    return accessToken;
  }

  const response = await axios.post(
    `${AMADEUS_BASE_URL}/v1/security/oauth2/token`,
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.AMADEUS_CLIENT_ID || '',
      client_secret: process.env.AMADEUS_CLIENT_SECRET || '',
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  const newAccessToken = response.data.access_token;
  if (typeof newAccessToken !== 'string') {
    throw new Error('Failed to authenticate with Amadeus: access_token not found in response');
  }

  accessToken = newAccessToken;
  tokenExpiresAt = Date.now() + response.data.expires_in * 1000;
  return accessToken;
}

export async function searchFlightOffers(params: FlightSearchCredentials): Promise<AmadeusFlightOfferResponse> {
  const token = await authenticate();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiParams: any = {
    originLocationCode: params.origin,
    destinationLocationCode: params.destination,
    departureDate: params.departureDate,
    adults: params.passengers.adults,
    children: params.passengers.children,
    infants: params.passengers.infants,
    travelClass: params.cabinClass,
    max: params.maxOffers || 200,
  };

  if (params.tripType === 'round-trip' && params.returnDate) {
    apiParams.returnDate = params.returnDate;
  }

  // Clamp the maximum number of offers to avoid oversized payloads
  const envDefaultMax = Number.parseInt(process.env.AMADEUS_MAX_OFFERS || '50', 10);
  const requestedMax = params.maxOffers ?? envDefaultMax;
  const safeMax = Math.min(requestedMax, envDefaultMax);
  apiParams.max = safeMax;

  const res = await axios.get<AmadeusFlightOfferResponse>(
    `${AMADEUS_BASE_URL}/v2/shopping/flight-offers`,
    {
      headers: { Authorization: `Bearer ${token}` },
      params: apiParams,
    }
  );


  return res.data;
}

// --- Pricing and Booking (Orders) ---

// Minimal typing for pricing response
interface PricingResponse {
  data: {
    type: string;
    flightOffers: FlightOffer[];
  };
}

function formatAmadeusError(err: any, context: string): Error {
  // Axios error with response body from Amadeus
  const resp = err?.response?.data;
  if (resp?.errors?.length) {
    const first = resp.errors[0];
    const code = first.code || first.title || 'UNKNOWN';
    const detail = first.detail || JSON.stringify(first);
    return new Error(`${context} failed [${code}]: ${detail}`);
  }
  return new Error(`${context} failed: ${err?.message || String(err)}`);
}

// Remove UI-enrichment fields Amadeus doesn't accept and normalize to their schema
function sanitizeFlightOffer(offer: any): FlightOffer {
  const pickAirport = (a: any) => {
    if (!a) return undefined;
    const out: any = {
      iataCode: a.iataCode,
      at: a.at,
      terminal: a.terminal,
    };
    // remove undefineds
    Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
    return out;
  };

  const pickSegment = (s: any) => {
    const out: any = {
      departure: pickAirport(s?.departure),
      arrival: pickAirport(s?.arrival),
      carrierCode: s?.carrierCode,
      number: s?.number ?? s?.flightNumber,
      aircraft: undefined as any,
      operating: undefined as any,
      duration: s?.duration,
      id: s?.id,
      numberOfStops: s?.numberOfStops,
    };
    // aircraft can be { code } or we might have aircraftCode on enriched data
    const aircraftCode = s?.aircraft?.code || s?.aircraftCode;
    if (aircraftCode) out.aircraft = { code: aircraftCode };
    // operating carrier
    const opCode = s?.operating?.carrierCode || s?.operatingCarrierCode;
    if (opCode) out.operating = { carrierCode: opCode };
    // remove undefineds
    Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
    return out;
  };

  const sanitizeTravelerPricing = (tp: any) => {
    const out: any = {
      travelerId: tp?.travelerId,
      fareOption: tp?.fareOption,
      travelerType: tp?.travelerType,
      associatedAdultId: tp?.associatedAdultId,
      price: tp?.price && {
        currency: tp.price.currency,
        total: tp.price.total,
        base: tp.price.base,
      },
      fareDetailsBySegment: Array.isArray(tp?.fareDetailsBySegment)
        ? tp.fareDetailsBySegment.map((fds: any) => ({
            segmentId: fds.segmentId,
            cabin: fds.cabin,
            fareBasis: fds.fareBasis,
            brandedFare: fds.brandedFare,
            class: fds.class,
            includedCheckedBags: (() => {
              const b = fds.includedCheckedBags;
              // Coerce to Amadeus expected object when empty array/missing
              if (Array.isArray(b) || b == null) return { quantity: 0 };
              if (typeof b === 'object') return b;
              return { quantity: 0 };
            })(),
          }))
        : undefined,
    };
    Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
    return out;
  };

  const clean: any = {
    type: 'flight-offer',
    id: offer.id,
    source: offer.source,
    instantTicketingRequired: offer.instantTicketingRequired,
    nonHomogeneous: offer.nonHomogeneous,
    oneWay: offer.oneWay,
    lastTicketingDate: offer.lastTicketingDate,
    numberOfBookableSeats: offer.numberOfBookableSeats,
    itineraries: Array.isArray(offer.itineraries)
      ? offer.itineraries.map((it: any) => ({
          duration: it?.duration,
          segments: Array.isArray(it?.segments) ? it.segments.map(pickSegment) : [],
        }))
      : [],
    price: offer.price && (() => {
      const fees = Array.isArray(offer.price.fees)
        ? offer.price.fees.map((f: any) => ({ amount: f.amount, type: f.type }))
        : undefined;
      const out: any = {
        currency: offer.price.currency,
        total: offer.price.total,
        base: offer.price.base,
        grandTotal: offer.price.grandTotal,
        fees,
      };
      Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
      return out;
    })(),
    pricingOptions: (() => {
      const po = offer.pricingOptions || {};
      const fareType = Array.isArray(po.fareType) && po.fareType.length ? po.fareType : ['PUBLISHED'];
      const includedCheckedBagsOnly = typeof po.includedCheckedBagsOnly === 'boolean' ? po.includedCheckedBagsOnly : false;
      return { fareType, includedCheckedBagsOnly };
    })(),
    validatingAirlineCodes: (() => {
      // If missing, derive from first segment's operating.carrierCode or carrierCode
      const provided = Array.isArray(offer?.validatingAirlineCodes) ? offer.validatingAirlineCodes : [];
      if (provided.length) return provided;
      const firstItin = Array.isArray(offer?.itineraries) ? offer.itineraries[0] : undefined;
      const firstSeg = Array.isArray(firstItin?.segments) ? firstItin.segments[0] : undefined;
      const op = firstSeg?.operating?.carrierCode || firstSeg?.operatingCarrierCode;
      const cc = op || firstSeg?.carrierCode;
      return cc ? [cc] : undefined;
    })(),
    travelerPricings: Array.isArray(offer.travelerPricings)
      ? offer.travelerPricings.map(sanitizeTravelerPricing)
      : undefined,
  };
  return clean as FlightOffer;
}

// Map our booking traveler/contact shapes to Amadeus expected schema
function mapTravelersToAmadeus(travelers: Traveler[]): any[] {
  return travelers.map((t) => {
    const contact: any = {};
    if (t.contact?.email) contact.emailAddress = t.contact.email;
    if (t.contact?.phone) {
      contact.phones = [
        {
          deviceType: 'MOBILE',
          number: t.contact.phone,
        },
      ];
    }
    const out: any = {
      id: String(t.id),
      dateOfBirth: t.dateOfBirth,
      name: {
        firstName: t.name.firstName,
        lastName: t.name.lastName,
      },
      gender: t.gender,
      associatedAdultId: t.associatedAdultId,
      contact: Object.keys(contact).length ? contact : undefined,
      documents: Array.isArray(t.documents)
        ? t.documents.map((d) => ({
            documentType: d.documentType,
            number: d.number,
            nationality: d.nationality,
            expiryDate: d.expiryDate,
            holder: d.holder,
          }))
        : undefined,
    };
    Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
    return out;
  });
}

function mapContactsToAmadeus(contacts?: BookingContact[]): any[] | undefined {
  if (!Array.isArray(contacts)) return undefined;
  return contacts.map((c) => ({
    emailAddress: c.emailAddress,
    phones: c.phones,
  }));
}

export async function priceFlightOffer(offer: FlightOffer): Promise<FlightOffer> {
  try {
    const token = await authenticate();
    const url = `${AMADEUS_BASE_URL}/v1/shopping/flight-offers/pricing`;
    const payload = {
      data: {
        type: 'flight-offers-pricing',
        flightOffers: [sanitizeFlightOffer(offer)],
      },
    };
    const res = await axios.post<PricingResponse>(url, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
    const priced = res.data?.data?.flightOffers?.[0];
    if (!priced) throw new Error('Amadeus pricing failed: no flight offer returned');
    return priced;
  } catch (e: any) {
    throw formatAmadeusError(e, 'Pricing');
  }
}

// Minimal typing for create order response
interface CreateOrderResponse {
  data: {
    id: string; // order id
    associatedRecords?: Array<{ reference: string; creationDate: string; originSystemCode: string }>;
  };
}

export interface CreateOrderArgs {
  flightOffer: FlightOffer;
  travelers: any[]; // TODO: strong-type
  contacts?: any[]; // optional
}

export async function createFlightOrder(args: CreateOrderArgs): Promise<{ orderId: string; pnr?: string }> {
  try {
    const token = await authenticate();
    const url = `${AMADEUS_BASE_URL}/v1/booking/flight-orders`;
    const payload = {
      data: {
        type: 'flight-order',
        flightOffers: [sanitizeFlightOffer(args.flightOffer)],
        travelers: mapTravelersToAmadeus(args.travelers as any),
        contacts: mapContactsToAmadeus(args.contacts as any),
      },
    };
    const res = await axios.post<CreateOrderResponse>(url, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
    const orderId = res.data?.data?.id;
    const pnr = res.data?.data?.associatedRecords?.[0]?.reference;
    if (!orderId) throw new Error('Amadeus create order failed: no order id');
    return { orderId, pnr };
  } catch (e: any) {
    throw formatAmadeusError(e, 'CreateOrder');
  }
}
