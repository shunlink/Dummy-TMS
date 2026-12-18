import { z } from "zod";
import { getPortalPasswordValidationError } from "./portal-password";
import { BUSINESS_TYPE_VALUES } from "./client-business-types";
import { VENDOR_PAYMENT_TERMS_TYPE_VALUES } from "./vendor-payment-terms";
import { DELIVERY_ZONE_VALUES, RELEASE_FILTER_ZONE_VALUES } from "./delivery-zones";
import { normalizePhone, normalizePhoneOrOriginal } from "./phone";
import {
  emailSchema,
  optionalEmailSchema,
  optionalGstinSchema,
  gstinSchema,
  optionalPanSchema,
  panSchema,
  optionalIfscSchema,
  ifscSchema,
  optionalPincodeSchema,
  pincodeSchema,
  otpSchema,
  vehicleRegSchema,
  isValidIndianMobile,
} from "./field-validators";

export { otpSchema } from "./field-validators";

const optStr = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v === "" || v == null ? null : v));

/**
 * Optional phone field. Always stored in canonical E.164 digits WITH the
 * country code (e.g. "9820012345" -> "919820012345") so it is ready to hand to
 * the WhatsApp Cloud API. Values that are not recognizable as a phone number
 * are kept as typed rather than silently dropped.
 */
const phoneStr = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v === "" || v == null ? null : v))
  .refine((v) => v == null || isValidIndianMobile(v), {
    message: "Please enter a valid 10-digit Indian mobile number.",
  })
  .transform((v) => (v == null ? null : normalizePhone(v) ?? normalizePhoneOrOriginal(v)));

/** Required Indian mobile — canonical E.164 storage. */
const requiredPhone = (message = "Valid phone number is required") =>
  z
    .string()
    .trim()
    .min(1, message)
    .refine((v) => isValidIndianMobile(v), {
      message: "Please enter a valid 10-digit Indian mobile number.",
    })
    .transform((v) => normalizePhone(v) ?? normalizePhoneOrOriginal(v) ?? v);

const optNum = z.preprocess(
  (v) => (v === "" || v == null ? null : Number(v)),
  z.number().nullable()
);

const optInt = z.preprocess(
  (v) => (v === "" || v == null ? null : Number(v)),
  z.number().int().nullable()
);

const optDate = z.preprocess(
  (v) => (v === "" || v == null ? null : new Date(v as string)),
  z.date().nullable()
);

const optBool = z.preprocess(
  (v) => v === true || v === "true" || v === "on" || v === 1 || v === "1",
  z.boolean()
);

export const ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "SALES",
  "OPERATIONS",
  "FINANCE",
  "VENDOR_TEAM",
  "CLIENT",
  "VENDOR",
  "DRIVER",
] as const;

export const TEAM_CODES = [
  "ADMIN",
  "SALES",
  "OPERATIONS",
  "FINANCE",
  "VENDOR_TEAM",
] as const;

const businessTypeEnum = z.enum(BUSINESS_TYPE_VALUES);

/** Empty string from HTML selects → null (optional field). */
const optionalBusinessType = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  businessTypeEnum.nullable().optional()
);

export const clientSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  businessType: optionalBusinessType,
  pan: optionalPanSchema,
  cin: optStr,
  msme: optStr,
  industry: optStr,
  website: optStr,
  contactName: optStr,
  phone: phoneStr,
  altPhone: phoneStr,
  email: optionalEmailSchema,
  accountsEmail: optionalEmailSchema,
  gstin: optionalGstinSchema,
  billingAddress: optStr,
  addressLine1: optStr,
  addressLine2: optStr,
  city: optStr,
  state: optStr,
  pincode: optionalPincodeSchema,
  country: optStr,
  shippingAddress: optStr,
  shippingCity: optStr,
  shippingState: optStr,
  shippingPincode: optionalPincodeSchema,
  creditLimit: optNum,
  paymentTerms: optInt,
  securityDeposit: optNum,
  bankName: optStr,
  bankAccount: optStr,
  bankIfsc: optionalIfscSchema,
  bankBranch: optStr,
  accountHolder: optStr,
  notes: optStr,
});

export const clientOnboardingPreferenceSchema = z.object({
  preference: z.enum(["SELF", "SHUNLINK"]),
});

/** Minimum client profile required to submit onboarding (PAN, GST, bank). */
export const clientOnboardingMandatorySchema = z.object({
  gstin: gstinSchema,
  pan: panSchema,
  bankName: z.string().trim().min(1, "Bank name is required"),
  bankAccount: z.string().trim().min(1, "Account number is required"),
  bankIfsc: ifscSchema,
  accountHolder: z.string().trim().min(1, "Account holder name is required"),
  bankBranch: optStr,
});

export const clientShunlinkAssistSchema = z.object({
  pan: panSchema,
  gstin: gstinSchema,
  businessType: businessTypeEnum,
  bankName: z.string().trim().min(1, "Bank name is required"),
  bankAccount: z.string().trim().min(1, "Account number is required"),
  bankIfsc: ifscSchema,
  bankBranch: optStr,
  accountHolder: z.string().trim().min(1, "Account holder name is required"),
});

export const clientOpsCompletionSchema = clientSchema.partial();

const deliveryZoneEnum = z.enum(DELIVERY_ZONE_VALUES);
const releaseFilterZoneEnum = z.enum(RELEASE_FILTER_ZONE_VALUES);

export const vendorSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  type: z.enum(["FLEET_OWNER", "BROKER"]).default("FLEET_OWNER"),
  contactName: optStr,
  phone: phoneStr,
  altPhone: phoneStr,
  email: optionalEmailSchema,
  whatsapp: phoneStr,
  gstin: optionalGstinSchema,
  pan: optionalPanSchema,
  msme: optStr,
  addressLine1: optStr,
  addressLine2: optStr,
  city: optStr,
  state: optStr,
  pincode: optionalPincodeSchema,
  bankName: optStr,
  bankAccount: optStr,
  bankIfsc: optStr,
  bankBranch: optStr,
  accountHolder: optStr,
  upiId: optStr,
  paymentTerms: optInt,
  paymentTermsType: z.preprocess(
    (v) => (v === "" || v == null ? null : v),
    z.enum(VENDOR_PAYMENT_TERMS_TYPE_VALUES).nullable().optional()
  ),
  tdsApplicable: optBool,
  notes: optStr,
  deliveryZones: z.array(deliveryZoneEnum).optional(),
});

const partnerPortalPasswordSchema = z.string().trim().superRefine((pwd, ctx) => {
  const err = getPortalPasswordValidationError(pwd);
  if (err) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
  }
});

const partnerPortalCredentialsSchema = z.object({
  email: emailSchema,
  password: partnerPortalPasswordSchema,
  phone: phoneStr,
});

export const provisionClientPartnerSchema = clientSchema.extend({
  portal: partnerPortalCredentialsSchema.optional(),
});

export const provisionVendorPartnerSchema = vendorSchema.extend({
  portal: partnerPortalCredentialsSchema.optional(),
});

export const partnerPortalCredentialsOnlySchema = partnerPortalCredentialsSchema;

export const vehicleSchema = z.object({
  registrationNumber: vehicleRegSchema,
  number: z.string().trim().optional(), // legacy alias
  vendorId: z.string().optional().nullable().transform((v) => (v === "" ? null : v)),
  vehicleTypeCode: z.string().optional(),
  type: z.string().default("TRUCK_17FT"),
  bodyType: optStr,
  capacity: optStr,
  capacityTons: optNum,
  make: optStr,
  model: optStr,
  year: optInt,
  ownership: optStr,
  rcNumber: optStr,
  rcExpiry: optDate,
  ownerName: optStr,
  ownerPan: optStr,
  insuranceNumber: optStr,
  insuranceCompany: optStr,
  insuranceExpiry: optDate,
  insuranceValue: optNum,
  fitnessExpiry: optDate,
  pucNumber: optStr,
  pucExpiry: optDate,
  permitType: optStr,
  permitNumber: optStr,
  permitExpiry: optDate,
  gpsEnabled: optBool,
  gpsDeviceId: optStr,
  fastagId: optStr,
  remarks: optStr,
});

export const driverSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: requiredPhone(),
  dlNumber: z.string().trim().min(4, "DL number is required"),
  dlExpiry: optDate,
  dateOfBirth: optDate,
  address: optStr,
  city: optStr,
  state: optStr,
  pincode: optionalPincodeSchema,
  deviceType: z.enum(["SMARTPHONE", "FEATURE_PHONE"]).default("SMARTPHONE"),
});

/** Operational indent origin (see also Bidding award handoff: `source: BIDDING`). */
export const indentSourceSchema = z.enum(["ADMIN", "REQUIREMENT", "IMPORT", "BIDDING"]);

export const indentSchema = z.object({
  clientId: z.string().min(1, "Client is required"),
  requirementId: z.string().optional().nullable().transform((v) => (v === "" ? null : v)),
  indentDate: optDate,
  // consignment details
  serviceType: z.string().default("GTA"),
  transactionType: z.string().default("SPOT"),
  insuranceType: z.string().default("NONE"),
  cargoType: z.string().default("GENERAL"),
  // consignor
  consignorName: optStr,
  consignorAddress: optStr,
  consignorCity: optStr,
  consignorState: optStr,
  consignorPincode: optionalPincodeSchema,
  consignorGstin: optionalGstinSchema,
  consignorContact: optStr,
  consignorPhone: phoneStr,
  pickupDate: optDate,
  pickupTime: optStr,
  // consignee
  consigneeName: optStr,
  consigneeAddress: optStr,
  consigneeCity: optStr,
  consigneeState: optStr,
  consigneePincode: optionalPincodeSchema,
  consigneeGstin: optionalGstinSchema,
  consigneeContact: optStr,
  consigneePhone: phoneStr,
  deliveryDate: optDate,
  deliveryTime: optStr,
  podDueAt: optDate,
  // vehicle
  vehicleType: z.string().default("TRUCK_17FT"),
  bodyType: optStr,
  quantity: z.preprocess((v) => (v == null || v === "" ? 1 : Number(v)), z.number().int().positive()),
  capacityCbm: optNum,
  // material
  materialDescription: optStr,
  packingType: optStr,
  packageCount: optInt,
  weightValue: optNum,
  weightUnit: z.string().default("MT"),
  weightKg: optNum,
  materialValue: optNum,
  hsnCode: optStr,
  invoiceNumber: optStr,
  invoiceValue: optNum,
  // freight
  clientRate: optNum,
  freightType: optStr,
  paymentMode: optStr,
  ewayBillRequired: optBool,
  ewayBill: z
    .object({
      mode: z.enum(["EXISTING", "NONE", "MANUAL"]).optional(),
      ewayBillNumber: optStr,
      status: optStr,
      supplierGstin: optionalGstinSchema,
      recipientGstin: optionalGstinSchema,
      documentType: optStr,
      documentNumber: optStr,
      documentDate: optStr,
      goodsDescription: optStr,
      hsnCode: optStr,
      quantity: optStr,
      value: optNum,
      origin: optStr,
      destination: optStr,
      transporterName: optStr,
      transporterGstin: optionalGstinSchema,
      vehicleNumber: optStr,
      validFrom: optStr,
      validUntil: optStr,
      source: z.enum(["CLIENT_PROVIDED", "SHUNLINK_GENERATED", "MANUAL"]).optional(),
      provider: optStr,
      fetchedAt: optStr,
    })
    .optional()
    .nullable(),
  specialInstructions: optStr,
  remarks: optStr,
});

export type IndentInput = z.infer<typeof indentSchema>;

const reqStr = (message: string) => z.string().trim().min(1, message);

const requiredDate = (label: string) =>
  z.preprocess(
    (v) => {
      if (v === "" || v == null) return undefined;
      if (v instanceof Date) return v;
      const d = new Date(v as string);
      return Number.isNaN(d.getTime()) ? undefined : d;
    },
    z.date({ required_error: `${label} is required`, invalid_type_error: `${label} is required` })
  );

const positiveClientRate = z.preprocess(
  (v) => (v === "" || v == null ? undefined : Number(v)),
  z
    .number({
      required_error: "Client rate is required",
      invalid_type_error: "Client rate is required",
    })
    .positive("Client rate must be greater than 0")
);

/** Strict validation when saving an indent from the admin form (create or full update). */
export const indentSaveSchema = z.object({
  clientId: z.string().min(1, "Client is required"),
  requirementId: z.string().optional().nullable().transform((v) => (v === "" ? null : v)),
  indentDate: requiredDate("Indent date"),
  serviceType: reqStr("Service type is required"),
  transactionType: reqStr("Transaction type is required"),
  insuranceType: reqStr("Insurance type is required"),
  cargoType: reqStr("Cargo type is required"),
  consignorName: reqStr("Consignor name is required"),
  consignorAddress: reqStr("Consignor address is required"),
  consignorCity: reqStr("Consignor city is required"),
  consignorState: reqStr("Consignor state is required"),
  consignorPincode: pincodeSchema,
  consignorGstin: gstinSchema,
  consignorContact: optStr,
  consignorPhone: phoneStr,
  pickupDate: requiredDate("Pickup date"),
  pickupTime: optStr,
  consigneeName: reqStr("Consignee name is required"),
  consigneeAddress: reqStr("Consignee address is required"),
  consigneeCity: reqStr("Consignee city is required"),
  consigneeState: reqStr("Consignee state is required"),
  consigneePincode: pincodeSchema,
  consigneeGstin: gstinSchema,
  consigneeContact: optStr,
  consigneePhone: phoneStr,
  deliveryDate: optDate,
  deliveryTime: optStr,
  podDueAt: optDate,
  vehicleType: reqStr("Vehicle type is required"),
  bodyType: optStr,
  quantity: z.preprocess(
    (v) => (v == null || v === "" ? undefined : Number(v)),
    z
      .number({ required_error: "Number of vehicles is required", invalid_type_error: "Invalid quantity" })
      .int()
      .positive("Number of vehicles must be at least 1")
  ),
  capacityCbm: optNum,
  materialDescription: optStr,
  packingType: optStr,
  packageCount: optInt,
  weightValue: optNum,
  weightUnit: z.string().default("MT"),
  weightKg: optNum,
  materialValue: optNum,
  hsnCode: optStr,
  invoiceNumber: optStr,
  invoiceValue: optNum,
  clientRate: positiveClientRate,
  freightType: optStr,
  paymentMode: optStr,
  ewayBillRequired: optBool,
  ewayBill: indentSchema.shape.ewayBill,
  specialInstructions: optStr,
  remarks: optStr,
});

export type IndentSaveInput = z.infer<typeof indentSaveSchema>;

export const requirementSchema = z.object({
  clientId: z.string().optional(),
  routeFrom: z.string().trim().min(1, "Origin is required"),
  routeTo: z.string().trim().min(1, "Destination is required"),
  vehicleType: z.string().default("TRUCK_17FT"),
  quantity: z.preprocess((v) => (v == null || v === "" ? 1 : Number(v)), z.number().int().positive()),
  cargoDetails: optStr,
  expectedDate: optDate,
  clientRate: optNum,
  bodyType: optStr,
  insuranceType: optStr,
  cargoType: optStr,
  capacityCbm: optNum,
  weightValue: optNum,
  weightUnit: optStr,
  packageCount: optInt,
  materialDescription: optStr,
  packingType: optStr,
  materialValue: optNum,
  hsnCode: optStr,
  freightType: optStr,
  paymentMode: optStr,
  pickupDate: optDate,
  pickupTime: optStr,
  deliveryDate: optDate,
  deliveryTime: optStr,
  specialInstructions: optStr,
  consignorName: optStr,
  consignorCity: optStr,
  consignorState: optStr,
  consignorPincode: optionalPincodeSchema,
  consignorAddress: optStr,
  consignorContact: optStr,
  consignorPhone: phoneStr,
  consigneeName: optStr,
  consigneeCity: optStr,
  consigneeState: optStr,
  consigneePincode: optionalPincodeSchema,
  consigneeAddress: optStr,
  consigneeContact: optStr,
  consigneePhone: phoneStr,
});

export const tripSchema = z.object({
  clientId: z.string().min(1),
  vendorId: z.string().min(1),
  vehicleId: z.string().min(1),
  driverId: z.string().optional().nullable().transform((v) => (v === "" ? null : v)),
  requirementId: z.string().optional().nullable().transform((v) => (v === "" ? null : v)),
  routeFrom: z.string().trim().min(1, "Origin is required"),
  routeTo: z.string().trim().min(1, "Destination is required"),
  cargoDetails: optStr,
  loadingWeight: optNum,
  clientRate: z.coerce.number(),
  vendorRate: z.coerce.number(),
  status: z.string().optional(),
});

const invoiceLineSchema = z.object({
  tripId: z.string().min(1),
  lineKind: z.enum(["FREIGHT", "LOADING", "UNLOADING"]).optional(),
  amount: optNum,
  gstRate: optNum,
  description: optStr,
  lrNumber: optStr,
  routeFrom: optStr,
  routeTo: optStr,
  cargoSummary: optStr,
  vehicleReg: optStr,
  indentNumber: optStr,
});

const invoiceBillingSchema = z.object({
  billingName: optStr,
  billingGstin: optStr,
  billingAddress: optStr,
  billingEmail: optStr,
  paymentTermsDays: optInt,
  issueDate: optStr,
});

export const invoiceSchema = z.object({
  clientId: z.string().min(1),
  tripIds: z.array(z.string()).min(1, "Select at least one trip"),
  gstRate: z.preprocess((v) => (v == null || v === "" ? 0.18 : Number(v)), z.number().min(0).max(1)),
  isUnderRcm: z.boolean().optional().default(false),
  issueDate: z.string().min(1).optional(),
  billing: invoiceBillingSchema.optional(),
  lines: z.array(invoiceLineSchema).optional(),
});

export const paymentSchema = z.object({
  tripId: z.string().min(1),
  amount: optNum,
  advanceAmount: optNum,
  tdsAmount: optNum,
  paymentMode: optStr,
  referenceNo: optStr,
});

export const userSchema = z.object({
  email: emailSchema,
  name: optStr,
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(ROLES),
  teamId: optStr,
  employeeCode: optStr,
  jobTitle: optStr,
  clientId: optStr,
  vendorId: optStr,
  driverId: optStr,
});

export const userUpdateSchema = z.object({
  name: optStr,
  role: z.enum(ROLES).optional(),
  teamId: optStr,
  employeeCode: optStr,
  jobTitle: optStr,
  password: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.string().min(6).optional()
  ),
  clientId: optStr,
  vendorId: optStr,
  driverId: optStr,
  isActive: z.boolean().optional(),
});

export const indentWorkflowSchema = z.object({
  action: z.enum([
    "submit_for_approval",
    "approve",
    "reject",
    "record_advance",
    "mark_pod",
    "record_balance",
  ]),
  approvalRemarks: optStr,
  advanceAmount: optNum,
  advanceMode: optStr,
  advanceReference: optStr,
  balanceAmount: optNum,
  balanceMode: optStr,
  balanceReference: optStr,
});

// New workflow schemas (Indent as single source of truth)

export const indentReleaseSchema = z.object({
  cities: z.array(z.string().trim().min(1)).min(1, "Select at least one vendor city"),
  zones: z.array(releaseFilterZoneEnum).optional().default([]),
});

export const advanceRequestSchema = z.object({
  requestedAmount: z.coerce.number().min(0, "Amount must be 0 or greater"),
  remarks: optStr,
});

export const advanceConfirmSchema = z.object({
  amount: z.coerce.number().min(0, "Amount must be 0 or greater"),
  remarks: optStr,
});

export const advanceDecisionSchema = z.object({
  requestedAmount: optNum,
  approvedAmount: optNum,
  status: z.enum(["PENDING", "APPROVED", "PAID", "REJECTED"]),
  mode: optStr,
  referenceNo: optStr,
  remarks: optStr,
});

export const internalAdvanceRaiseSchema = z.object({
  tripId: z.string().min(1, "Trip is required"),
  vendorId: z.string().min(1, "Vendor is required"),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  remarks: optStr,
});

export const vendorBulkAdvanceBodySchema = z
  .object({
    remarks: optStr,
    items: z
      .array(
        z.object({
          tripId: z.string().min(1),
          requestedAmount: z.coerce.number().positive("Amount must be greater than zero"),
        })
      )
      .min(1)
      .optional(),
    totalAmount: z.coerce.number().positive("Total amount must be greater than zero").optional(),
    split: z.enum(["equal", "max"]).optional(),
  })
  .refine((d) => Boolean(d.items?.length) || (d.totalAmount != null && d.split), {
    message: "Provide items[] or totalAmount with split (equal or max)",
    path: ["items"],
  });

export const tripAdvanceRequestSchema = z.object({
  source: z.enum(["SHUNLINK", "EXTERNAL"]).default("SHUNLINK"),
  requestedAmount: z.coerce.number().positive("Amount must be greater than zero").optional(),
  externalProvider: optStr,
  remarks: optStr,
}).refine(
  (d) => d.source !== "SHUNLINK" || (d.requestedAmount != null && d.requestedAmount > 0),
  { message: "Requested amount is required for platform advance", path: ["requestedAmount"] }
).refine(
  (d) => d.source !== "EXTERNAL" || Boolean(d.externalProvider?.trim()),
  { message: "External provider is required", path: ["externalProvider"] }
);

export const advanceNegotiateSchema = z.object({
  negotiatedAmount: z.coerce.number().positive("Negotiated amount must be greater than zero"),
  remarks: optStr,
});

export const advanceActionSchema = z.object({
  action: z.enum([
    "approve",
    "negotiate",
    "reject",
    "process",
    "mark_processed",
    "accept_negotiation",
    "gateway_initiate",
    "gateway_approve_execute",
  ]),
  beneficiaryId: optStr,
  paymentId: optStr,
  amount: optNum,
  negotiatedAmount: optNum,
  remarks: optStr,
});

export const advancePaymentSchema = z.object({
  paidAmount: z.coerce.number().positive("Amount to pay must be greater than zero"),
  paymentMethod: z.string().min(1, "Payment method is required"),
  paymentDate: z.string().min(1, "Payment date is required"),
  utrReference: z.string().min(1, "UTR / transaction reference is required"),
  bankAccountUsed: optStr,
  remarks: optStr,
});

export const balancePaymentActionSchema = z.object({
  action: z.enum(["approve", "process", "record_payment", "gateway_initiate", "gateway_approve_execute"]),
  beneficiaryId: optStr,
  paymentId: optStr,
  paymentMode: optStr,
  paymentDetails: optStr,
  utrReference: optStr,
  chequeNumber: optStr,
  amount: optNum,
  paidAt: optStr,
  remarks: optStr,
});

export const clientPaymentSchema = z.object({
  clientId: z.string().min(1),
  paymentType: z.enum(["ADVANCE", "PAYMENT", "OTHER"]).default("PAYMENT"),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  paidAt: z.string().min(1, "Payment date is required"),
  paymentMode: optStr,
  referenceNo: optStr,
  chequeNumber: optStr,
  notes: optStr,
  invoiceId: optStr,
  indentId: optStr,
  tripId: optStr,
});

export const tripChargeSchema = z.object({
  chargeType: z.enum(["DETENTION", "DEDUCTION", "OTHER"]),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  description: optStr,
});

export const clientPaymentUpdateSchema = clientPaymentSchema.partial().extend({
  clientId: optStr,
});

export const vendorPaymentSchema = z.object({
  vendorId: z.string().min(1),
  tripId: z.string().min(1),
  paymentType: z.enum(["ADVANCE", "BALANCE", "OTHER"]).default("BALANCE"),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  paidAt: z.string().min(1, "Payment date is required"),
  paymentMode: optStr,
  referenceNo: optStr,
  chequeNumber: optStr,
  notes: optStr,
  advanceAmount: optNum,
  tdsAmount: optNum,
});

export const externalAdvanceUpdateSchema = z.object({
  action: z.literal("update_external"),
  requestedAmount: optNum,
  approvedAmount: optNum,
  externalReference: optStr,
  remarks: optStr,
});

export const placementSchema = z.object({
  action: z.enum(["vehicle_reached", "reopen"]),
  remarks: optStr,
  indentLineId: optStr,
});

export const allocationSchema = z
  .object({
    vendorId: optStr,
    quoteId: optStr,
    vendorRate: optNum,
  })
  .refine((d) => d.vendorId || d.quoteId, { message: "vendorId or quoteId is required" });

export const allocationModeSchema = z.object({
  mode: z.enum(["BIDDING", "MANUAL"]),
});

export const reallocationSchema = z.object({
  reason: z.string().trim().min(2, "Reallocation reason is required"),
  vendorId: optStr,
  quoteId: optStr,
  vendorRate: optNum,
});

export const vehicleAssignmentSchema = z.object({
  registrationNumber: vehicleRegSchema,
  vehicleTypeCode: optStr,
  bodyTypeCode: optStr,
  capacityTons: optNum,
  capacityCbm: optNum,
  remarks: optStr,
  indentLineId: optStr,
});

export const indentDriverSchema = z.object({
  name: z.string().trim().min(1, "Driver name is required"),
  dlNumber: z.string().trim().min(4, "DL number is required"),
  phone: requiredPhone(),
  deviceType: z.enum(["SMARTPHONE", "FEATURE_PHONE"]).default("SMARTPHONE"),
  address: optStr,
  city: optStr,
  state: optStr,
  pincode: optionalPincodeSchema,
  indentLineId: optStr,
});

export const createTripFromIndentSchema = z.object({
  indentLineId: optStr,
});

export const driverLoginOtpRequestSchema = z.object({
  dlNumber: z.string().trim().min(4, "DL number is required").transform((v) => v.replace(/\s+/g, "").toUpperCase()),
  phone: requiredPhone(),
});

/** Public driver self-registration from Shunlink Sarathi mobile app. */
export const driverMobileSignupSchema = z.object({
  name: z.string().trim().min(2, "Full name is required"),
  dlNumber: z.string().trim().min(4, "DL number is required").transform((v) => v.replace(/\s+/g, "").toUpperCase()),
  phone: requiredPhone(),
});

export const driverOtpSendSchema = z.object({
  phone: requiredPhone(),
});

export const driverOtpVerifySchema = z.object({
  otp: otpSchema,
});

/** Forgot-password: step 1 — request an email OTP. */
export const forgotPasswordRequestSchema = z.object({
  email: emailSchema,
});

/** Forgot-password: step 2 — verify the OTP and set a new password. */
export const forgotPasswordResetSchema = z.object({
  email: emailSchema,
  otp: otpSchema,
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

export const podSchema = z.object({
  source: z.enum(["DRIVER", "EMPLOYEE", "VENDOR"]).default("DRIVER"),
  remarks: optStr,
});

export const podReviewSchema = z.object({
  action: z.enum(["verify", "reject"]),
  podId: z.string().min(1),
  rejectionReason: optStr,
});

export const importantEventActionSchema = z.object({
  action: z.enum(["acknowledge", "resolve", "dismiss"]),
  remarks: optStr,
});

export const trackingPingSchema = z.object({
  indentId: optStr,
  lat: z.coerce.number(),
  lng: z.coerce.number(),
  source: z.enum(["GPS", "CELL"]).default("GPS"),
  accuracyMeters: optNum,
  provider: optStr,
});

const cellIdSchema = z.union([
  z.string().trim().regex(/^\d+$/, "cellId must be a non-negative integer"),
  z.coerce.number().int().nonnegative(),
  z.bigint(),
]);

export const trackingIngestSchema = z
  .object({
    tripId: z.string().min(1, "tripId is required"),
    lat: z.coerce.number().optional(),
    lng: z.coerce.number().optional(),
    mcc: z.coerce.number().int().nonnegative().optional(),
    mnc: z.coerce.number().int().nonnegative().optional(),
    lac: z.coerce.number().int().nonnegative().optional(),
    cellId: cellIdSchema.optional(),
    accuracyMeters: optNum,
    provider: optStr,
  })
  .superRefine((data, ctx) => {
    const hasGps = data.lat != null && data.lng != null;
    const hasPartialGps = (data.lat != null) !== (data.lng != null);
    const hasCell =
      data.mcc != null && data.mnc != null && data.lac != null && data.cellId != null;
    const hasPartialCell =
      [data.mcc, data.mnc, data.lac, data.cellId].some((v) => v != null) && !hasCell;

    if (hasPartialGps) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide both lat and lng for GPS tracking",
        path: ["lat"],
      });
    }
    if (hasPartialCell) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide mcc, mnc, lac, and cellId together for cell-tower tracking",
        path: ["mcc"],
      });
    }
    if (!hasGps && !hasCell) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either lat/lng (GPS) or mcc/mnc/lac/cellId (cell tower)",
      });
    }
    if (hasGps && hasCell) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide GPS or cell-tower fields, not both",
      });
    }
  });

export const signupSchema = z
  .object({
    name: z.string().trim().optional(),
    email: emailSchema,
    password: z.string().min(8, "Password must be at least 8 characters"),
    phone: requiredPhone(),
    role: z.enum(["CLIENT", "VENDOR"]),
    companyName: optStr,
  })
  .superRefine((data, ctx) => {
    const company = data.companyName?.trim() ?? "";
    if (company.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          data.role === "CLIENT" ? "Company name is required" : "Business / fleet name is required",
        path: ["companyName"],
      });
    }
  });

export const vendorQuoteSchema = z
  .object({
    action: z.enum(["submit", "accept"]).optional(),
    quoteId: optStr,
    quotedRate: z.coerce.number().positive().optional(),
    vehicleId: optStr,
    remarks: optStr,
  })
  .refine((data) => data.action === "accept" || data.quotedRate != null, {
    message: "quotedRate is required",
    path: ["quotedRate"],
  });

export const onboardingSubmitSchema = z.object({
  remarks: optStr,
});

export const onboardingDecisionSchema = z.object({
  action: z.enum(["approve", "reject"]),
  remarks: optStr,
});

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

export function formatZodIssues(issues: z.ZodIssue[]): string {
  return issues
    .map((i) => {
      const field = i.path.join(".") || "body";
      return `${field}: ${i.message}`;
    })
    .join("; ");
}

export function zodFieldErrors(issues: z.ZodIssue[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.join(".") || "body";
    if (!out[key]) out[key] = i.message;
  }
  return out;
}

/** Split indent save Zod issues into main form keys vs nested `ewayBill.*` fields. */
export function splitIndentSaveFieldErrors(issues: z.ZodIssue[]): {
  form: Record<string, string>;
  eway: Record<string, string>;
} {
  const form: Record<string, string> = {};
  const eway: Record<string, string> = {};
  for (const i of issues) {
    const path = i.path.join(".");
    if (!path || path === "body") continue;
    if (path.startsWith("ewayBill.")) {
      const sub = path.slice("ewayBill.".length);
      if (sub && !eway[sub]) eway[sub] = i.message;
    } else if (!form[path]) {
      form[path] = i.message;
    }
  }
  return { form, eway };
}

/** Short user-facing summary for indent save validation (toast / banner). */
export function summarizeIndentSaveIssues(issues: z.ZodIssue[]): string {
  const messages = issues.map((i) => i.message).filter(Boolean);
  if (messages.length === 0) return "Some fields need attention before you can save.";
  const unique: string[] = [];
  for (const m of messages) {
    if (!unique.includes(m)) unique.push(m);
  }
  if (unique.length === 1) return unique[0];
  const preview = unique.slice(0, 2).join(" · ");
  return unique.length > 2 ? `${unique.length} fields need attention — ${preview}…` : preview;
}

export function validate<S extends z.ZodTypeAny>(
  schema: S,
  data: unknown
): ValidationResult<z.output<S>> {
  const result = schema.safeParse(data);
  if (!result.success) {
    return { success: false, error: formatZodIssues(result.error.issues) };
  }
  return { success: true, data: result.data };
}
