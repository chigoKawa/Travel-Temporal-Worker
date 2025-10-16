import { z } from 'zod';
import { format, parseISO } from 'date-fns';


export const flightSearchSchema = z.object({
  origin: z.string().min(3, 'Origin must be at least 3 characters'),
  destination: z.string().min(3, 'Destination must be at least 3 characters'),
  departureDate: z.string().transform((dateStr, ctx) => {
    try {
      return format(parseISO(dateStr), 'yyyy-MM-dd');
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid departure date format. Expected YYYY-MM-DD.',
      });
      return z.NEVER;
    }
  }),
  returnDate: z.string().optional().transform((dateStr, ctx) => {
    if (!dateStr) return undefined;
    try {
      return format(parseISO(dateStr), 'yyyy-MM-dd');
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid return date format. Expected YYYY-MM-DD.',
      });
      return z.NEVER;
    }
  }),
  tripType: z.enum(['one-way', 'round-trip']),
  passengers: z.object({
    adults: z.number().int().min(1, 'At least one adult passenger is required'),
    children: z.number().int().optional(),
    infants: z.number().int().optional(),
    childrenAges: z.array(z.number().int()).optional(),
  }),
  cabinClass: z.enum(['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']).optional(),
  maxOffers: z.number().int().optional(),
  userCurrency: z.string().length(3, 'Currency must be a 3-letter code').default('USD'),
}).refine(data => {
  return !(data.tripType === 'round-trip' && !data.returnDate);
}, {
  message: 'Return date is required for round-trip flights',
  path: ['returnDate'],
});

export type FlightSearchCredentials = z.infer<typeof flightSearchSchema>;

export function validateAndShapeFlightSearch(data: unknown): FlightSearchCredentials {
  return flightSearchSchema.parse(data);
}
