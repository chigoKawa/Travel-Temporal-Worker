import { apiClient } from './api';
import { MetadataResponse } from '../../types/backend';
import { BookingCompletePayload, ProgressUpdatePayload } from '../../types/booking';

// --- Metadata Enrichment --- //

interface MetadataRequest {
  airportCodes: string[];
  airlineCodes: string[];
}



export async function fetchMetadata(request: MetadataRequest): Promise<MetadataResponse> {
  try {
    return await apiClient.post('/consumer/enrichment/flight-search', request);
  } catch (error) {
    throw new Error('Backend metadata fetch failed');
  }
}

// --- Currency Conversion --- //

export async function fetchConversionRate(from: string, to: string): Promise<{ rate: number }> {
  try {
    return await apiClient.get('/consumer/currency/conversion', {
      params: { from, to },
    });
  } catch (error) {
    throw new Error('Currency conversion fetch failed');
  }
}

// --- Search Result Storage & Notification --- //

export async function storeFlightResults(workflowId: string, offers: any[]): Promise<void> {
  try {
    await apiClient.post('/consumer/searches/flight-results', { workflowId, offers });
  } catch (error) {
    throw new Error('Flight results storage failed');
  }
}

export async function notifyClientComplete(workflowId: string): Promise<void> {
  try {
    await apiClient.post('/consumer/searches/flights-notify-complete', { workflowId });
  } catch (error) {
    throw new Error('Client notification failed');
  }
}

export async function cleanupFlightResults(workflowId: string): Promise<void> {
  try {
    await apiClient.post('/consumer/searches/flights-cleanup', { workflowId });
    console.log(`[${workflowId}] Successfully triggered cleanup.`);
  } catch (error) {
    throw new Error('Flight results cleanup failed');
  }
}

// --- Booking callbacks (progress & completion) --- //

export async function postBookingProgress(update: ProgressUpdatePayload): Promise<void> {
  try {
    await apiClient.post('/consumer/bookings/progress', update);
  } catch (error) {
    throw new Error('Booking progress update failed');
  }
}

export async function postBookingComplete(payload: BookingCompletePayload): Promise<void> {
  try {
    await apiClient.post('/consumer/bookings/notify-complete', payload);
  } catch (error) {
    throw new Error('Booking completion notification failed');
  }
}
