🛫 Flight Search & Transformation Workflow – Feature Plan

📌 **Objective**
Implement a Temporal workflow that:
- Searches for flight offers from a primary vendor (e.g., Amadeus).
- Fallbacks to another vendor (e.g., TBO Holidays) if necessary.
- Transforms the vendor-specific response into a vendor-agnostic format.
- Enriches and resolves missing metadata via backend APIs.
- Converts all pricing to the user’s currency using backend conversion rates.
- Stores the results in the backend, notifies the client when the search is complete, and automatically cleans up the data after a set period.

⚙️ **Temporal Workflow Structure**

✅ **Input to Workflow**
```typescript
{
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
  passengers: {
    adults: number;
    children: number;
    infants: number;
  };
  cabinClass: string;
  userCurrency: string; // User's preferred currency, from X-Currency header
}
```

🧭 **Workflow Execution Plan**
```mermaid
graph TD
    A[Start Workflow] --> B[Search Flights with Amadeus]
    B -->|Success| C[Transform Amadeus Data]
    C --> D[Enrich Metadata]
    D --> E[Convert Prices to User Currency]
    E --> F[Store Results & Notify Client]
    F --> L[Sleep for 2 Hours]
    L --> M[Cleanup Stored Results]

    B -->|Fail| G[Search Flights with TBO]
    G -->|Success| H[Transform TBO Data]
    H --> I[Enrich Metadata]
    I --> J[Convert Prices to User Currency]
    J --> K[Store Results & Notify Client]
    K --> L
```

🧩 **Activities Overview**

- **Search Vendors (e.g., `searchAmadeusFlightOffers`)**: Makes an HTTP request to a vendor API. It includes retry logic and returns the raw vendor response.

- **Transform Data**: This is a pure function, not an activity, that runs in the workflow process. It converts the raw vendor response into the `UnifiedFlightOffer` format and performs an initial, fast enrichment using the `dictionaries` provided in the vendor's response.

- ✅ **Enrich Metadata (`enrichFlightOffersActivity`)**: After the initial transformation, this activity enhances the data further using our backend.
  - **Collect**: It gathers a unique set of all airport and airline IATA codes from the transformed flight offers.
  - **Fetch**: It makes a single, batched API call to our Laravel backend (`/api/consumer/enrichment/flight-search`) with these unique codes.
  - **Stitch**: It merges the rich metadata (full airport names, city names, airline names, logos, etc.) from the backend response back into the flight offers.

- ✅ **Convert Prices (`convertPricesActivity`)**: This activity converts all monetary values to the user's preferred currency.
  - It calls a backend endpoint (`/api/consumer/currency/conversion`) to get the correct conversion rate.
  - To ensure financial precision and avoid floating-point errors, all calculations are performed using the `decimal.js` library.

- ✅ **Store & Notify (`storeAndNotifyActivity`)**: Handles the results processing.
  - It batches the flight offers and sends them to a backend endpoint for storage (`/api/consumer/searches/results`).
  - After all batches are stored, it calls a second endpoint (`/api/consumer/searches/notify-complete`) to trigger a real-time notification to the client.

- ✅ **Cleanup Stale Results (`cleanupFlightResultsActivity`)**: A durable, delayed activity to maintain database hygiene.
  - The workflow sleeps for 2 hours after storing results.
  - After the sleep, this activity is called to trigger a backend endpoint (`/api/consumer/searches/flights-cleanup`) that deletes the stale results for that `workflowId`.

🧠 **Data Format (`UnifiedFlightOffer`)**

The `UnifiedFlightOffer` and its related types in `temporal/src/types/unified.ts` serve as the canonical data model for all flight search results within the system. The pricing types (`Price`, `Fee`, `TravelerPrice`) have been refactored into dedicated interfaces for better code structure and type safety.

🚀 **API Layer Enhancements**

- **Unique Workflow IDs**: To ensure robustness and prevent race conditions, the API route (`/api/search-travel`) now generates a unique `workflowId` for each search request using `uuidv4()` instead of the non-unique `Date.now()`.

🔁 **Retry Logic**
- Vendor searches will use exponential backoff.
- If the primary vendor fails, the workflow will trigger a search with a secondary vendor.
- Enrichment and conversion activities will have their own retry policies.

