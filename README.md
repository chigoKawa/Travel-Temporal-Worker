# Temporal Worker App

This is a simple Temporal.io application with an Express API to trigger a workflow.

## Setup

1.  **Install dependencies:**

    ```bash
    npm install
    ```

2.  **Create a `.env` file:**

    Copy the `.env.example` file to a new file named `.env`.

    ```bash
    copy .env.example .env
    ```

    You can modify the `TEMPORAL_SERVER_URL` and `API_PORT` in the `.env` file if needed.

## Running the Application

1.  **Start the Temporal development server:**

    Make sure you have Docker installed and running. Then, you can use the Temporal CLI to start a local development server:

    ```bash
    temporal server start-dev --db-filename temporal.db
    ```

2.  **Run the worker and API server:**

    In a new terminal, run the following command to build the TypeScript code and start both the worker and the API server concurrently:

    ```bash
    npm start
    ```

    This will:
    -   Compile the TypeScript files into the `dist` directory.
    -   Start the Temporal worker, which will listen for tasks on the `start-travel-search` task queue.
    -   Start the Express API server.

## Triggering the Workflow

You can trigger the workflow by sending a POST request to the `/start-workflow` endpoint. Here's an example using `curl`:

```bash
curl -X POST http://localhost:3000/start-workflow \
-H "Content-Type: application/json" \
-H "X-Currency: CAD" \
-d '{
  "from": "SFO",
  "to": "LAX",
  "departureDate": "2024-08-15"
}'
```

This will start the `exampleWorkflow`, and you should see the workflow ID in the response. You can observe the worker logs in your terminal to see the activities being executed.
