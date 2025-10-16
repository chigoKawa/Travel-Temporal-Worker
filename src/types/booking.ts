export interface BookingEnvelope {
  booking: BookingPayload;
}

export interface BookingPayload {
  id: number;
  reference?: string;
  currency: string; // ISO 4217
  total_amount_minor?: number;
  contact_info?: Record<string, unknown>;
  // Travelers required for vendor bookings that need passenger identities (e.g., Amadeus)
  travelers?: Traveler[];
  // Optional contacts array for providers that support it (Amadeus allows contacts)
  contacts?: BookingContact[];
  items: BookingItem[];
}

export type ProductType = 'flight'; // v1 flights only

export interface BookingItem {
  id: number;
  product_type: ProductType;
  vendor_name: 'amadeus' | 'tbo' | 'hotelbeds';
  quantity?: number;
  // For flights, this matches Amadeus FlightOffer shape
  data: unknown;
}

export type BookingItemStatus = 'pending' | 'in_progress' | 'confirmed' | 'failed';

export type FinalBookingStatus = 'confirmed' | 'partially_confirmed' | 'failed';

export interface ProgressUpdatePayload {
  bookingId: number;
  itemId: number;
  product_type: string;
  status: BookingItemStatus;
  vendor_reference?: string | null;
  message?: string;
}

export interface BookingCompletePayload {
  bookingId: number;
  finalStatus: FinalBookingStatus;
}

// Traveler and contact types (minimal set for Amadeus Orders)
export interface TravelerName {
  firstName: string;
  lastName: string;
}

export interface TravelerDocument {
  documentType: string; // e.g., PASSPORT
  number: string;
  nationality?: string;
  expiryDate?: string; // YYYY-MM-DD
  holder: boolean;
}

export interface TravelerContact {
  email?: string;
  phone?: string;
}

export interface Traveler {
  id: string; // must align with travelerPricings[].travelerId in FlightOffer
  name: TravelerName;
  dateOfBirth: string; // YYYY-MM-DD
  gender?: 'MALE' | 'FEMALE' | 'UNSPECIFIED';
  // For infants, Amadeus requires linking to an adult traveler by id
  associatedAdultId?: string;
  contact?: TravelerContact;
  documents?: TravelerDocument[];
}

export interface BookingContact {
  emailAddress: string;
  phones?: Array<{ deviceType?: 'MOBILE' | 'LANDLINE'; countryCallingCode?: string; number?: string }>;
}
