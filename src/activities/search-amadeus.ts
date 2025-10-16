import { searchFlightOffers } from '../services/amadeus';
import { FlightSearchCredentials } from '../validators/flight-search-validator';
import { transformAmadeusFlightOffers } from '../services/transformers/amadeus/flight-transform';
import { UnifiedFlightOffer } from '../types/unified';
import { Context } from '@temporalio/activity';
import { uploadBufferToS3 } from '../services/storage/s3';

export async function searchAmadeusFlightOffers(
  args: FlightSearchCredentials
): Promise<UnifiedFlightOffer[]> {
  try {
    const { workflowId } = Context.current().info.workflowExecution;
    console.log('args in activity', args);
    const { userCurrency, ...searchParams } = args;
    const amadeusResponse = await searchFlightOffers(searchParams as FlightSearchCredentials);
    // Upload raw offers to S3 and record keys by offer id
    const basePrefix = (process.env.S3_BASE_PREFIX || '').replace(/^\/+|\/+$/g, '');
    const prefix = basePrefix
      ? `${basePrefix}/searches/${workflowId}/offers/amadeus`
      : `searches/${workflowId}/offers/amadeus`;
    const idToKey = new Map<string, string>();
    for (const offer of amadeusResponse.data || []) {
      const key = `${prefix}/${offer.id}.json`;
      const body = Buffer.from(JSON.stringify(offer), 'utf-8');
      await uploadBufferToS3({ buffer: body, key, contentType: 'application/json', cacheControl: 'private, max-age=86400' });
      idToKey.set(offer.id, key);
    }
    // Transform inside the activity to minimize payload size crossing into the workflow
    const unified: UnifiedFlightOffer[] = transformAmadeusFlightOffers(amadeusResponse).map((u) => ({
      ...u,
      rawKey: idToKey.get(u.id),
    }));

    // Preflight size guard: trim to a safe chunk if needed to avoid exceeding payload limits
    const SAFE_MAX_BYTES = 800_000; // ~0.8 MB conservative cap for activity result
    const trimmed = trimToSize(unified, SAFE_MAX_BYTES);
    if (trimmed.length < unified.length) {
      console.log(`Trimmed offers from ${unified.length} to ${trimmed.length} to stay under payload limit.`);
    }
    return trimmed;
  } catch (error: any) {
    console.error('Amadeus flight search failed:', error?.response?.data || error);
    throw new Error('Failed to fetch flight offers from Amadeus');
  }
}

function trimToSize(items: UnifiedFlightOffer[], maxBytes: number): UnifiedFlightOffer[] {
  const result: UnifiedFlightOffer[] = [];
  let size = 2; // account for array brackets
  for (const it of items) {
    const s = JSON.stringify(it);
    const bytes = utf8Length(s) + (result.length > 0 ? 1 : 0); // comma between items
    if (size + bytes > maxBytes) break;
    result.push(it);
    size += bytes;
  }
  return result;
}

function utf8Length(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
  }
  return bytes;
}
