import { UnifiedFlightOffer } from '../types/unified';
import { storeFlightResults, notifyClientComplete } from '../services/api-clients/backend-client';
import { Context } from '@temporalio/activity';

const BATCH_SIZE = 50;

interface StoreAndNotifyArgs {
  offers: UnifiedFlightOffer[];
}

export async function storeAndNotifyActivity({ offers }: StoreAndNotifyArgs): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;

  if (!offers.length) {
    console.log(`[${workflowId}] No offers to store. Notifying client immediately.`);
    await notifyClientComplete(workflowId);
    return;
  }

  // Batch and store the results
  for (let i = 0; i < offers.length; i += BATCH_SIZE) {
    const batch = offers.slice(i, i + BATCH_SIZE);
    console.log(`[${workflowId}] Storing batch ${i / BATCH_SIZE + 1}...`);
    await storeFlightResults(workflowId, batch);
  }

  // Notify the client that all results are stored
  console.log(`[${workflowId}] All batches stored. Notifying client.`);
  await notifyClientComplete(workflowId);
}
