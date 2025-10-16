import { AmadeusFlightOfferResponse, Dictionaries, FlightOffer as AmadeusFlightOffer, Itinerary as AmadeusItinerary, Segment as AmadeusSegment, TravelerPricing as AmadeusTravelerPricing, FareDetailsBySegment as AmadeusFareDetails } from "../../../types/amadeus";
import { UnifiedFlightOffer, FlightItinerary, FlightSegment, TravelerPricing, FareDetailsBySegment, Amenity, AirportInfo } from "../../../types/unified";

export function transformAmadeusFlightOffers(amadeusResponse: AmadeusFlightOfferResponse): UnifiedFlightOffer[] {
  const { data, dictionaries } = amadeusResponse;
  return (data ?? []).map(offer => transformSingleOffer(offer, dictionaries));
}

function transformSingleOffer(offer: AmadeusFlightOffer, dictionaries: Dictionaries): UnifiedFlightOffer {
  return {
    id: offer.id,
    vendor: 'amadeus',
    source: offer.source,
    instantTicketingRequired: offer.instantTicketingRequired,
    lastTicketingDate: offer.lastTicketingDate,
    numberOfBookableSeats: offer.numberOfBookableSeats,
    price: {
      currency: offer.price.currency,
      total: offer.price.total,
      base: offer.price.base,
      fees: offer.price.fees?.map(fee => ({ amount: fee.amount, type: fee.type })),
      grandTotal: offer.price.grandTotal,
    },
    itineraries: (offer.itineraries ?? []).map(itinerary => transformItinerary(itinerary, dictionaries)),
    travelerPricings: (offer.travelerPricings ?? []).map(transformTravelerPricing),
  };
}

function transformItinerary(itinerary: AmadeusItinerary, dictionaries: Dictionaries): FlightItinerary {
  return {
    duration: itinerary.duration,
    segments: (itinerary.segments ?? []).map(segment => transformSegment(segment, dictionaries)),
  };
}

function transformSegment(segment: AmadeusSegment, dictionaries: Dictionaries): FlightSegment {
  return {
    id: segment.id,
    departure: transformAirportInfo(segment.departure, dictionaries),
    arrival: transformAirportInfo(segment.arrival, dictionaries),
    carrierCode: segment.carrierCode,
    carrierName: dictionaries.carriers[segment.carrierCode],
    operatingCarrierCode: segment.operating?.carrierCode,
    operatingCarrierName: segment.operating?.carrierCode ? dictionaries.carriers[segment.operating.carrierCode] : undefined,
    flightNumber: segment.number,
    aircraftCode: segment.aircraft.code,
    aircraftName: dictionaries.aircraft[segment.aircraft.code],
    duration: segment.duration,
    numberOfStops: segment.numberOfStops,
  };
}

function transformAirportInfo(airportInfo: any, dictionaries: Dictionaries): AirportInfo {
    const location = dictionaries.locations[airportInfo.iataCode];
    return {
        iataCode: airportInfo.iataCode,
        name: location ? `${location.cityCode}, ${location.countryCode}` : undefined, // Example enrichment
        city: location?.cityCode,
        country: location?.countryCode,
        terminal: airportInfo.terminal,
        at: airportInfo.at,
    };
}

function transformTravelerPricing(pricing: AmadeusTravelerPricing): TravelerPricing {
  return {
    travelerId: pricing.travelerId,
    fareOption: pricing.fareOption,
    travelerType: pricing.travelerType as 'ADULT' | 'CHILD' | 'INFANT',
    price: {
      currency: pricing.price.currency,
      total: pricing.price.total,
      base: pricing.price.base,
    },
    fareDetailsBySegment: (pricing.fareDetailsBySegment ?? []).map(transformFareDetails),
  };
}

function transformFareDetails(details: AmadeusFareDetails): FareDetailsBySegment {
  return {
    segmentId: details.segmentId,
    cabin: details.cabin as 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST',
    fareBasis: details.fareBasis,
    brandedFare: details.brandedFare,
    brandedFareLabel: details.brandedFareLabel,
    class: details.class,
    includedCheckedBags: details.includedCheckedBags ? { quantity: details.includedCheckedBags.quantity } : undefined,
    includedCabinBags: details.includedCabinBags ? { quantity: details.includedCabinBags.quantity } : undefined,
    amenities: (details.amenities ?? []).map(transformAmenity),
  };
}

function transformAmenity(amenity: any): Amenity {
    return {
        description: amenity.description,
        isChargeable: amenity.isChargeable,
        amenityType: amenity.amenityType,
        amenityProvider: amenity.amenityProvider.name,
    };
}
