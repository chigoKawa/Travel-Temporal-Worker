import * as dotenv from 'dotenv';
dotenv.config();
import { NativeConnection, Worker } from '@temporalio/worker';

import * as activities from './activities';

run().catch((err) => console.log(err));

async function run() {
  console.log("hello from worker.ts");
  const connection = await NativeConnection.connect({
    address: process.env.TEMPORAL_SERVER_ADDRESS || '127.0.0.1:7233',
    // In production, pass options to configure TLS and other settings.
  });
  try {
    const worker = await Worker.create({
      connection,
      workflowsPath: require.resolve('./workflows/workflows.ts'),
      activities,
      taskQueue: 'start-travel-search',
    });
    await worker.run();
  } finally {
    connection.close();
  }
}
