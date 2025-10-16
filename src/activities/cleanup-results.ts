import { Context } from '@temporalio/activity';
import { cleanupFlightResults } from '../services/api-clients/backend-client';

export async function cleanupFlightResultsActivity(): Promise<void> {
  const { workflowId } = Context.current().info.workflowExecution;
  console.log(`[${workflowId}] Starting cleanup activity.`);
  await cleanupFlightResults(workflowId);
}
