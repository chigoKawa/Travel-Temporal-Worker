import { UnifiedFlightOffer, FlightSegment, AirportInfo } from '../types/unified';
import { fetchMetadata } from '../services/api-clients/backend-client';
import { MetadataResponse } from '../types/backend';

export async function enrichFlightOffersActivity(offers: UnifiedFlightOffer[]): Promise<UnifiedFlightOffer[]> {
  if (!offers.length) {
    return [];
  }

  // 1. Collect unique IDs
  const airportCodes = new Set<string>();
  const airlineCodes = new Set<string>();

  offers.forEach(offer => {
    offer.itineraries.forEach(itinerary => {
      itinerary.segments.forEach(segment => {
        airportCodes.add(segment.departure.iataCode);
        airportCodes.add(segment.arrival.iataCode);
        airlineCodes.add(segment.carrierCode);
        if (segment.operatingCarrierCode) {
          airlineCodes.add(segment.operatingCarrierCode);
        }
      });
    });
  });

  // 2. Fetch metadata from backend
  const metadata = await fetchMetadata({
    airportCodes: Array.from(airportCodes),
    airlineCodes: Array.from(airlineCodes),
  });

  // 3. Stitch the data back into the offers
  return offers.map(offer => stitchOffer(offer, metadata));
}

function stitchOffer(offer: UnifiedFlightOffer, metadata: MetadataResponse): UnifiedFlightOffer {
  const stitchedItineraries = offer.itineraries.map(itinerary => {
    const stitchedSegments = itinerary.segments.map(segment => stitchSegment(segment, metadata));
    return { ...itinerary, segments: stitchedSegments };
  });
  return { ...offer, itineraries: stitchedItineraries };
}

function stitchSegment(segment: FlightSegment, metadata: MetadataResponse): FlightSegment {
  const enrichedDeparture = stitchAirportInfo(segment.departure, metadata);
  const enrichedArrival = stitchAirportInfo(segment.arrival, metadata);

  const carrierData = metadata.airlines[segment.carrierCode];
  const operatingCarrierData = segment.operatingCarrierCode ? metadata.airlines[segment.operatingCarrierCode] : undefined;

  return {
    ...segment,
    departure: enrichedDeparture,
    arrival: enrichedArrival,
    carrierName: carrierData?.name || segment.carrierName,
    operatingCarrierName: operatingCarrierData?.name || segment.operatingCarrierName,
    carrierLogoUrl: carrierData?.logoUrl || segment.carrierLogoUrl,
    operatingCarrierLogoUrl: operatingCarrierData?.logoUrl || segment.operatingCarrierLogoUrl,
  };
}

function stitchAirportInfo(airport: AirportInfo, metadata: MetadataResponse): AirportInfo {
  const airportData = metadata.airports[airport.iataCode];
  if (!airportData) {
    return airport;
  }
  return {
    ...airport,
    name: airportData.name,
    city: airportData.city,
    country: airportData.country,
  };
}
