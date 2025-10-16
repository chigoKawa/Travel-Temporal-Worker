// services/flight-transformer.ts

import { parseISO, differenceInMinutes } from 'date-fns';

interface FlightSegment {
  from: string;
  to: string;
  airline: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
}

interface TransformedFlight {
  id: string;
  price: number;
  currency: string;
  airline: string;
  segments: FlightSegment[];
  origin: string;
  destination: string;
  totalDuration: number;
}

export function transformFlightOffer(offer: any, searchCriteria: any): TransformedFlight | null {
  const itinerary = offer.itineraries?.[0];
  const segments = itinerary?.segments;

  if (!segments || segments.length === 0) return null;

  const first = segments[0];
  const last = segments[segments.length - 1];

  const flightSegments: FlightSegment[] = segments.map((seg: any) => {
    const dep = parseISO(seg.departure.at);
    const arr = parseISO(seg.arrival.at);
    return {
      from: seg.departure.iataCode,
      to: seg.arrival.iataCode,
      airline: seg.carrierCode,
      departureTime: seg.departure.at,
      arrivalTime: seg.arrival.at,
      durationMinutes: differenceInMinutes(arr, dep),
    };
  });

  const price = parseFloat(offer.price?.total || '0');
  const currency = offer.price?.currency || 'USD';
  const airline = offer.validatingAirlineCodes?.[0] || 'UNKNOWN';
  const origin = first.departure.iataCode;
  const destination = last.arrival.iataCode;

  const totalDuration = differenceInMinutes(parseISO(last.arrival.at), parseISO(first.departure.at));

  return {
    id: offer.id,
    price,
    currency,
    airline,
    origin,
    destination,
    totalDuration,
    segments: flightSegments,
  };
}
