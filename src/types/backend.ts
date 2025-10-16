export interface EnrichedAirportData {
  iataCode: string;
  name: string;
  city: string;
  country: string;
}

export interface EnrichedAirlineData {
  iataCode: string;
  name: string;
  logoUrl?: string;
}

export interface MetadataResponse {
  airports: Record<string, EnrichedAirportData>;
  airlines: Record<string, EnrichedAirlineData>;
}
