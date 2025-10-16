import { z } from 'zod';
import { BookingEnvelope, BookingItem } from '../types/booking';

const productTypeEnum = z.enum(['flight'] as const);

const bookingItemSchema: z.ZodType<BookingItem> = z.object({
  id: z.number().int(),
  product_type: productTypeEnum,
  vendor_name: z.enum(['amadeus', 'tbo', 'hotelbeds']),
  quantity: z.number().int().optional(),
  data: z.unknown().refine((v) => typeof v === 'object' && v !== null, {
    message: 'data must be an object',
  }),
});

const bookingPayloadSchema = z.object({
  id: z.number().int(),
  reference: z.string().optional(),
  currency: z.string().length(3),
  total_amount_minor: z.number().int().optional(),
  contact_info: z.record(z.string(), z.unknown()).optional(),
  items: z.array(bookingItemSchema).min(1),
});

export const bookingEnvelopeSchema = z.object({
  booking: bookingPayloadSchema,
});

export type BookingEnvelopeInput = z.infer<typeof bookingEnvelopeSchema>;

export function validateAndShapeBooking(input: unknown): BookingEnvelope {
  const parsed = bookingEnvelopeSchema.parse(input);
  return parsed as BookingEnvelope;
}
