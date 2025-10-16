import * as dotenv from 'dotenv';
dotenv.config();
import { Client, Connection } from '@temporalio/client';

const client: Client = makeClient();

function makeClient(): Client {
  console.log(process.env.TEMPORAL_SERVER_ADDRESS);
  console.log("hello from client.ts");
  const connection = Connection.lazy({
    address: process.env.TEMPORAL_SERVER_ADDRESS,
    // In production, pass options to configure TLS and other settings.
  });
  return new Client({ connection });
}

export function getTemporalClient(): Client {
  return client;
}
