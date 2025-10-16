import Handlebars from 'handlebars';
import puppeteer from 'puppeteer';
import { Context } from '@temporalio/activity';
import { logger } from '../utils/logger';
import { BookingPayload, BookingItem } from '../types/booking';

interface GenerateArgs {
  booking: BookingPayload;
  item: BookingItem;
  vendor_reference?: string;
}

interface GenerateResult {
  base64: string; // PDF as base64
}

const baseTemplate = `
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Voucher {{booking.reference}} - Item {{item.id}}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; color: #111; }
    .header { display: flex; align-items: center; justify-content: space-between; }
    .brand { font-weight: 700; font-size: 18px; }
    h1 { font-size: 20px; margin: 16px 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .box { border: 1px solid #ddd; border-radius: 8px; padding: 12px; }
    .muted { color: #555; font-size: 12px; }
    .code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">Travel Voucher</div>
    <div class="muted">Booking #{{booking.id}} • Item #{{item.id}}</div>
  </div>
  <h1>{{productTitle}}</h1>
  <div class="grid">
    <div class="box">
      <div><strong>Booking Ref:</strong> <span class="code">{{booking.reference}}</span></div>
      <div><strong>Vendor Ref:</strong> <span class="code">{{vendor_reference}}</span></div>
      <div><strong>Product Type:</strong> {{item.product_type}}</div>
      <div><strong>Vendor:</strong> {{item.vendor_name}}</div>
      <div><strong>Currency:</strong> {{booking.currency}}</div>
    </div>
    <div class="box">
      <div class="muted">Present this voucher at check-in. A government-issued ID may be required.</div>
      <div class="muted">This document contains confidential information.</div>
    </div>
  </div>
</body>
</html>
`;

export async function generateVoucherActivity(args: GenerateArgs): Promise<GenerateResult> {
  const { workflowId } = Context.current().info.workflowExecution;
  const log = logger('booking.voucher');
  log.info('voucher_generate_start', { workflowId, bookingId: args.booking.id, itemId: args.item.id });

  const template = Handlebars.compile(baseTemplate);
  const html = template({
    booking: args.booking,
    item: args.item,
    vendor_reference: args.vendor_reference || '—',
    productTitle: `${(args.item as any)?.data?.title || 'Flight Voucher'}`,
  });

  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
    log.info('voucher_generate_done', { workflowId, size: pdfBuffer.length });
    // Ensure Node Buffer for proper base64 encoding across TS typings
    const base64 = Buffer.from(pdfBuffer).toString('base64');
    return { base64 };
  } finally {
    await browser.close();
  }
}
