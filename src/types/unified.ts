export interface Fee {
  amount: string;
  type: string;
}

export interface Price {
  currency: string;
  total: string;
  base: string;
  fees?: Fee[];
  grandTotal: string;
}

export interface UnifiedFlightOffer {
  id: string;
  vendor: 'amadeus' | 'tbo' | 'unknown';
  source: string;
  instantTicketingRequired: boolean;
  lastTicketingDate?: string;
  numberOfBookableSeats: number;
  price: Price;
  itineraries: FlightItinerary[];
  travelerPricings: TravelerPricing[];
  // Optional reference to raw vendor offer stored in S3
  rawKey?: string;
}

export interface FlightItinerary {
  duration: string; 
  segments: FlightSegment[];
}

export interface FlightSegment {
  id: string;
  departure: AirportInfo;
  arrival: AirportInfo;
  carrierCode: string; // Marketing carrier
  carrierName?: string;
  operatingCarrierCode?: string;
  operatingCarrierName?: string;
  flightNumber: string;
  aircraftCode: string;
  aircraftName?: string;
  duration: string;
  numberOfStops: number;
  carrierLogoUrl?: string;
  operatingCarrierLogoUrl?: string;
}

export interface AirportInfo {
  iataCode: string;
  name?: string;
  city?: string;
  country?: string;
  terminal?: string;
  at: string; // ISO 8601 date-time
}

export interface TravelerPrice {
  currency: string;
  total: string;
  base: string;
}

export interface TravelerPricing {
  travelerId: string;
  fareOption: string;
  travelerType: 'ADULT' | 'CHILD' | 'INFANT';
  price: TravelerPrice;
  fareDetailsBySegment: FareDetailsBySegment[];
}

export interface FareDetailsBySegment {
  segmentId: string;
  cabin: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
  fareBasis: string;
  brandedFare?: string;
  brandedFareLabel?: string;
  class: string; // Booking class, e.g., 'Y', 'J'
  includedCheckedBags?: { quantity: number };
  includedCabinBags?: { quantity: number };
  amenities: Amenity[];
}

export interface Amenity {
  description: string;
  isChargeable: boolean;
  amenityType: string;
  amenityProvider: string;
}
