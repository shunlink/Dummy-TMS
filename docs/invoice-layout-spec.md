# Shunlink tax invoice layout (reference: BuckleTrack)

Source: `docs/pdf/invoice-format-buckletrack.pdf`

## Page

- **A4 portrait** (single page when line count is small; grows naturally with rows).
- **No QR / IRN / stamp / signature image.** Optional **Ack Number** under the logo when saved on the invoice.

## Section order

1. Computer-generated banner + registered office line
2. Logo (Shunlink) · **Tax Invoice** · E. & O.E
3. **Quad grid:** Bill To | Invoice meta (no, **Dated** = invoice `issueDate`, ref, **Invoice Type** = `RCM` or `FCM` from `ClientInvoice.isUnderRcm`, trip, booking, pickup, delivery) · Bill From | **Invoice due date**, **Mode/Terms of Payment** = literal **Agreed Terms**
4. **RCM / GTA remarks** bar (RCM wording when `isUnderRcm`; FCM shows charged GST % when applicable)
5. **Line table:** Sl.No., Particulars, LR No., Vehicle Type, Container No., Wt. (MT), Invoice No., Vehicle No., HSN/SAC, Amount (per trip / LR)
6. **Totals:** amount in words (+ italic *This Invoice is under RCM* when `isUnderRcm`) + LR remarks | **FCM:** Total, CGST/SGST/IGST, Grand Total · **RCM:** Total and Grand Total only (same as freight subtotal)
7. **Footer:** bank details + terms | “For {company}” (no signatory image)
8. Jurisdiction line

## Data mapping

See `loadInvoicePrintSnapshot` in `src/lib/services/invoice-document.service.ts` and date helpers in `src/lib/invoice-dates.ts`. Persisted `dueDate` on `ClientInvoice` is invoice `createdAt` + payment terms; `issueDate` is set at invoice creation and is not moved on finalize.
