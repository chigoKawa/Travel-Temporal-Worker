import express from "express";
import { getTemporalClient } from "./temporal/client";
import { v4 as uuidv4 } from "uuid";
import { validateAndShapeFlightSearch } from "./validators/flight-search-validator";
import { validateAndShapeBooking } from "./validators/booking-validator";
import { ZodError } from "zod";
import dotenv from "dotenv";
// import asyncHandler from 'express-async-handler';

dotenv.config();

const app = express();
app.use(express.json());

const port = process.env.API_PORT || 4119;



app.post("/search-travel", async (req, res) => {
  try {
    const userCurrency = (req.headers["x-currency"] as string) || "USD";
    const bodyWithCurrency = { ...req.body, userCurrency };

    const validatedData = validateAndShapeFlightSearch(bodyWithCurrency);

    const client = getTemporalClient();
    const handle = await client.workflow.start("searchVendorsWorkflow", {
      args: [validatedData],
      taskQueue: "start-travel-search",
      workflowId: `wf-${uuidv4()}`,
    });

// Post-payment hook: backend calls this AFTER verifying payment success.
// Triggers a dedicated workflow to generate/upload voucher(s) and email the customer.
app.post("/post-payment", async (req, res) => {
  try {
    // Accept the same booking envelope structure as /book-travel for now
    const validated = validateAndShapeBooking(req.body);

    const client = getTemporalClient();
    const handle = await client.workflow.start("postPaymentWorkflow", {
      args: [validated.booking],
      taskQueue: "start-travel-search",
      workflowId: `postpay-${validated.booking.id}-${uuidv4()}`,
    });

    res.json({
      workflowId: handle.workflowId,
      statusEndpoint: `/workflow-status/${handle.workflowId}`,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ message: "Invalid booking payload", errors: error.flatten().fieldErrors });
    }
    console.error("Error starting post-payment workflow:", error);
    res.status(500).json({ message: "An unexpected error occurred." });
  }
});
    res.json({
      workflowId: handle.workflowId,
      statusEndpoint: `/workflow-status/${handle.workflowId}`,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        message: "Invalid search criteria",
        errors: error.flatten().fieldErrors,
      });
    }
    console.error("Error starting workflow:", error);
    res.status(500).json({ message: "An unexpected error occurred." });
  }
});

// Fire-and-forget booking entrypoint; returns workflowId immediately
app.post("/book-travel", async (req, res) => {
  try {
    // Reuse same auth model as search (X-Temporal-Token enforced by backend-client when we call back)
    const validated = validateAndShapeBooking(req.body);

    const client = getTemporalClient();
    const handle = await client.workflow.start("bookingWorkflow", {
      args: [validated.booking],
      taskQueue: "start-travel-search",
      workflowId: `booking-${validated.booking.id}`,
    });

    res.json({
      workflowId: handle.workflowId,
      statusEndpoint: `/booking-status/${handle.workflowId}`,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ message: "Invalid booking payload", errors: error.flatten().fieldErrors });
    }
    console.error("Error starting booking workflow:", error);
    res.status(500).json({ message: "An unexpected error occurred." });
  }
});

app.get("/workflow-status/:id", async (req, res) => {
  try {
    const client = getTemporalClient();
    const handle = client.workflow.getHandle(req.params.id);
    const result = await handle.describe();
    res.json(result);
  } catch (err) {
    res.status(404).json({ message: "Workflow not found" });
  }
});

app.listen(port, () => {
  console.log(`API server listening on port ${port}`);
});
