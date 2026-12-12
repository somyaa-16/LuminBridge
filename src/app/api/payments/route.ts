import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { appendAuditEntry, getStore } from "@/lib/demo-store";
import { isConsultationProviderConfiguredFor } from "@/lib/consultation-provider";
import { getHospitalRouteAccountId } from "@/lib/razorpay-route";
import type {
  HospitalQuoteRequest,
  HospitalTreatmentPayment,
  PlatformFeePayment,
} from "@/lib/types";

const FACILITATION_FEE_MINOR = 45000;
const FACILITATION_FEE_CURRENCY = "USD";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function publicPayment(payment: PlatformFeePayment | null) {
  if (!payment) return null;
  return {
    status: payment.status,
    amount_minor: payment.amount_minor,
    currency: payment.currency,
    paid_at: payment.paid_at,
  };
}

function checkoutPayment(payment: PlatformFeePayment, keyId: string) {
  if (!payment.razorpay_order_id) {
    throw new Error("Cannot resume Razorpay checkout without an order ID.");
  }
  return {
    key_id: keyId,
    order_id: payment.razorpay_order_id,
    amount: payment.amount_minor,
    currency: payment.currency,
    payment: publicPayment(payment),
  };
}

function publicHospitalPayment(payment: HospitalTreatmentPayment | null) {
  if (!payment) return null;
  return {
    status: payment.status,
    amount_minor: payment.amount_minor,
    currency: payment.currency,
    transfer_status: payment.transfer_status,
    settlement_status: payment.settlement_status,
    captured_at: payment.captured_at,
    paid_at: payment.paid_at,
  };
}

function hospitalCheckout(
  payment: HospitalTreatmentPayment,
  keyId: string
) {
  if (!payment.razorpay_order_id) {
    throw new Error("Cannot resume Razorpay checkout without an order ID.");
  }
  return {
    key_id: keyId,
    order_id: payment.razorpay_order_id,
    amount: payment.amount_minor,
    currency: payment.currency,
    hospital_payment: publicHospitalPayment(payment),
  };
}

function hasValidCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const provided = Buffer.from(signature, "hex");
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function getLockedQuote(quoteId: string) {
  return getStore().hospitalQuotes.find(
    (quote) =>
      quote.quote_id === quoteId &&
      quote.status === "PRICE_LOCKED" &&
      quote.surgeon_reviewed &&
      Boolean(quote.locked_at) &&
      Boolean(quote.valid_until) &&
      Date.parse(quote.valid_until!) > Date.now()
  );
}

function hospitalTreatmentAmountMinor(quote: HospitalQuoteRequest): number | null {
  if (quote.hospital_amount_inr === null) return null;
  const amountInr =
    quote.hospital_amount_inr +
    (quote.additional_charges ?? []).reduce(
      (total, charge) => total + charge.amount_inr,
      0
    );
  const amountMinor = Math.round(amountInr * 100);
  return Number.isSafeInteger(amountMinor) && amountMinor > 0
    ? amountMinor
    : null;
}

function auditHospitalPayment(
  payment: HospitalTreatmentPayment,
  action: string
) {
  const store = getStore();
  appendAuditEntry({
    grant_id: null,
    case_id: payment.case_id,
    actor_id:
      store.cases.find((entry) => entry.case_id === payment.case_id)
        ?.patient_id ?? "patient",
    actor_role: "PATIENT",
    action,
    resource_id: payment.payment_record_id,
  });
}

async function refreshHospitalRouteStatus(
  payment: HospitalTreatmentPayment,
  keyId: string,
  keySecret: string
): Promise<void> {
  if (!payment.razorpay_order_id || !payment.razorpay_payment_id) return;

  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const paymentResponse = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.razorpay_payment_id)}`,
    { headers: { Authorization: authorization }, cache: "no-store" }
  );
  if (!paymentResponse.ok) {
    console.error("Razorpay hospital payment lookup failed with HTTP", paymentResponse.status);
    throw new Error("Razorpay could not refresh the hospital payment status.");
  }
  const razorpayPayment = (await paymentResponse.json()) as {
    id?: unknown;
    order_id?: unknown;
    amount?: unknown;
    currency?: unknown;
    status?: unknown;
    captured?: unknown;
  };
  if (
    razorpayPayment.id !== payment.razorpay_payment_id ||
    razorpayPayment.order_id !== payment.razorpay_order_id ||
    razorpayPayment.amount !== payment.amount_minor ||
    razorpayPayment.currency !== payment.currency ||
    razorpayPayment.status !== "captured" ||
    razorpayPayment.captured !== true
  ) {
    throw new Error("Razorpay has not confirmed the captured INR hospital payment.");
  }

  if (!payment.captured_at) payment.captured_at = new Date().toISOString();
  if (
    payment.status === "CREATED" ||
    payment.status === "INITIALIZING" ||
    payment.status === "VERIFY_PENDING"
  ) {
    payment.status = "CAPTURED";
    auditHospitalPayment(payment, "VERIFY_CAPTURED_HOSPITAL_TREATMENT_PAYMENT");
  }

  const transfersResponse = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.razorpay_payment_id)}/transfers`,
    { headers: { Authorization: authorization }, cache: "no-store" }
  );
  if (!transfersResponse.ok) {
    console.error("Razorpay Route transfer lookup failed with HTTP", transfersResponse.status);
    throw new Error("Razorpay could not verify the hospital transfer.");
  }
  const transferCollection = (await transfersResponse.json()) as {
    items?: unknown;
  };
  if (!Array.isArray(transferCollection.items)) {
    throw new Error("Razorpay returned an invalid Route transfer response.");
  }
  if (transferCollection.items.length === 0) {
    payment.status = "TRANSFER_PENDING";
    payment.transfer_id = null;
    payment.transfer_status = null;
    payment.settlement_status = null;
    return;
  }

  const transfer = transferCollection.items[0];
  const transferMatches =
    transferCollection.items.length === 1 &&
    isRecord(transfer) &&
    transfer.recipient === payment.route_account_id &&
    transfer.amount === payment.amount_minor &&
    transfer.currency === payment.currency &&
    typeof transfer.id === "string";
  if (!transferMatches) {
    const previousStatus = payment.status;
    payment.status = "TRANSFER_FAILED";
    payment.transfer_status = isRecord(transfer) &&
      typeof transfer.status === "string"
      ? transfer.status
      : "invalid";
    payment.settlement_status =
      isRecord(transfer) && typeof transfer.settlement_status === "string"
        ? transfer.settlement_status
        : null;
    if (previousStatus !== "TRANSFER_FAILED") {
      auditHospitalPayment(payment, "HOSPITAL_ROUTE_TRANSFER_MISMATCH");
    }
    return;
  }

  if (!isRecord(transfer) || typeof transfer.id !== "string") {
    throw new Error("Razorpay returned an invalid Route transfer.");
  }
  payment.transfer_id = transfer.id;
  payment.transfer_status =
    typeof transfer.status === "string" ? transfer.status : null;
  payment.settlement_status =
    typeof transfer.settlement_status === "string"
      ? transfer.settlement_status
      : null;
  if (
    payment.transfer_status === "failed" ||
    payment.transfer_status === "reversed" ||
    payment.transfer_status === "partially_reversed"
  ) {
    const previousStatus = payment.status;
    payment.status = "TRANSFER_FAILED";
    if (previousStatus !== "TRANSFER_FAILED") {
      auditHospitalPayment(payment, "HOSPITAL_ROUTE_TRANSFER_FAILED");
    }
  } else if (
    payment.transfer_status === "processed" &&
    payment.settlement_status === "settled"
  ) {
    if (payment.status !== "PAID") {
      payment.status = "PAID";
      payment.paid_at = new Date().toISOString();
      auditHospitalPayment(payment, "VERIFY_HOSPITAL_ROUTE_SETTLEMENT");
    }
  } else if (payment.transfer_status === "processed") {
    payment.status = "SETTLEMENT_PENDING";
  } else {
    payment.status = "TRANSFER_PENDING";
  }
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const quoteId = search.get("quote_id");
  if (!quoteId) return failure("quote_id is required", 400);

  const quote = getLockedQuote(quoteId);
  if (!quote) return failure("A clinician-approved Price-Locked quote is required.", 409);

  const store = getStore();
  const payment =
    store.platformPayments.find((entry) => entry.quote_id === quoteId) ?? null;
  const hospitalPayment =
    store.hospitalTreatmentPayments.find(
      (entry) => entry.quote_id === quoteId
    ) ?? null;
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (
    hospitalPayment &&
    hospitalPayment.razorpay_payment_id &&
    keyId &&
    keySecret &&
    [
      "CAPTURED",
      "VERIFY_PENDING",
      "TRANSFER_PENDING",
      "SETTLEMENT_PENDING",
      "TRANSFER_FAILED",
    ].includes(
      hospitalPayment.status
    )
  ) {
    try {
      await refreshHospitalRouteStatus(hospitalPayment, keyId, keySecret);
    } catch (error) {
      console.error("Razorpay Route status refresh failed:", error);
      return failure(
        error instanceof Error
          ? error.message
          : "Hospital payment status could not be refreshed.",
        502
      );
    }
  }

  return NextResponse.json({
    payment: publicPayment(payment),
    hospital_payment: publicHospitalPayment(hospitalPayment),
    order_id:
      payment?.status === "CREATED" ? payment.razorpay_order_id : null,
    key_id:
      payment?.status === "CREATED"
        ? keyId ?? null
        : null,
    checkout_available:
      Boolean(keyId && keySecret) &&
      isConsultationProviderConfiguredFor(quote.hospital_id),
    hospital_order_id:
      hospitalPayment?.status === "CREATED"
        ? hospitalPayment.razorpay_order_id
        : null,
    hospital_key_id:
      hospitalPayment?.status === "CREATED" ? keyId ?? null : null,
    hospital_checkout_available:
      Boolean(
        keyId &&
          keySecret &&
          payment?.status === "PAID" &&
          getHospitalRouteAccountId(quote.hospital_id)
      ),
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const store = getStore();

    if (body.action === "create_order") {
      if (typeof body.quote_id !== "string" || !body.quote_id.trim()) {
        return failure("quote_id is required", 400);
      }

      const quote = getLockedQuote(body.quote_id.trim());
      if (!quote) {
        return failure(
          "Payment is available only after hospital confirmation and clinician-approved Price Lock.",
          409
        );
      }

      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        return failure(
          "Razorpay checkout is unavailable until server credentials and USD merchant support are configured.",
          503
        );
      }
      if (!isConsultationProviderConfiguredFor(quote.hospital_id)) {
        return failure(
          "This hospital's authenticated consultation integration is not configured. No payment has been created.",
          503
        );
      }

      const existingPayment = store.platformPayments.find(
        (entry) => entry.quote_id === quote.quote_id
      );
      if (existingPayment?.status === "PAID") {
        return NextResponse.json({ payment: publicPayment(existingPayment) });
      }
      if (existingPayment) {
        if (existingPayment.status === "INITIALIZING") {
          return failure("A Razorpay order is already being created for this quotation.", 409);
        }
        return NextResponse.json(checkoutPayment(existingPayment, keyId));
      }

      const payment: PlatformFeePayment = {
        payment_record_id: `PAY-${randomUUID()}`,
        case_id: quote.case_id,
        quote_id: quote.quote_id,
        hospital_id: quote.hospital_id,
        razorpay_order_id: null,
        razorpay_payment_id: null,
        amount_minor: FACILITATION_FEE_MINOR,
        currency: FACILITATION_FEE_CURRENCY,
        status: "INITIALIZING",
        created_at: new Date().toISOString(),
        paid_at: null,
      };
      store.platformPayments.push(payment);

      let razorpayOrder: {
        id?: unknown;
        amount?: unknown;
        currency?: unknown;
        status?: unknown;
      };
      try {
        const response = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: FACILITATION_FEE_MINOR,
            currency: FACILITATION_FEE_CURRENCY,
            receipt: `LB${randomUUID().replace(/-/g, "")}`,
            notes: { product: "LuminBridge patient facilitation fee" },
          }),
          cache: "no-store",
        });

        if (!response.ok) {
          store.platformPayments.splice(store.platformPayments.indexOf(payment), 1);
          console.error("Razorpay order creation failed with HTTP", response.status);
          return failure(
            "Razorpay could not create the USD order. Confirm USD/international payments are enabled for the merchant account.",
            502
          );
        }
        razorpayOrder = (await response.json()) as {
          id?: unknown;
          amount?: unknown;
          currency?: unknown;
          status?: unknown;
        };
      } catch (error) {
        store.platformPayments.splice(store.platformPayments.indexOf(payment), 1);
        throw error;
      }

      if (
        typeof razorpayOrder.id !== "string" ||
        !/^order_[A-Za-z0-9]+$/.test(razorpayOrder.id) ||
        razorpayOrder.amount !== FACILITATION_FEE_MINOR ||
        razorpayOrder.currency !== FACILITATION_FEE_CURRENCY ||
        razorpayOrder.status !== "created"
      ) {
        store.platformPayments.splice(store.platformPayments.indexOf(payment), 1);
        console.error("Razorpay returned an order with unexpected terms.");
        return failure("Razorpay returned an invalid USD order.", 502);
      }

      payment.razorpay_order_id = razorpayOrder.id;
      payment.status = "CREATED";
      appendAuditEntry({
        grant_id: null,
        case_id: quote.case_id,
        actor_id:
          store.cases.find((entry) => entry.case_id === quote.case_id)
            ?.patient_id ?? "patient",
        actor_role: "PATIENT",
        action: "CREATE_FACILITATION_PAYMENT_ORDER",
        resource_id: payment.payment_record_id,
      });

      return NextResponse.json(checkoutPayment(payment, keyId));
    }

    if (body.action === "create_hospital_order") {
      if (typeof body.quote_id !== "string" || !body.quote_id.trim()) {
        return failure("quote_id is required.", 400);
      }

      const quote = getLockedQuote(body.quote_id.trim());
      if (!quote) {
        return failure(
          "A current, clinician-approved Price-Locked quotation is required.",
          409
        );
      }
      const platformPayment = store.platformPayments.find(
        (entry) =>
          entry.case_id === quote.case_id &&
          entry.quote_id === quote.quote_id &&
          entry.hospital_id === quote.hospital_id &&
          entry.status === "PAID"
      );
      if (!platformPayment) {
        return failure(
          "Pay the $450 USD LuminBridge facilitation fee before hospital treatment payment.",
          402
        );
      }

      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      const routeAccountId = getHospitalRouteAccountId(quote.hospital_id);
      if (!keyId || !keySecret || !routeAccountId) {
        return failure(
          "Hospital checkout is unavailable until it is explicitly enabled, Razorpay Route is approved, this hospital's linked account is configured, and INR payments are enabled. No order was created.",
          503
        );
      }

      const amountMinor = hospitalTreatmentAmountMinor(quote);
      if (amountMinor === null) {
        return failure(
          "The confirmed hospital amount cannot be converted into a valid INR payment amount.",
          409
        );
      }

      const existingPayment = store.hospitalTreatmentPayments.find(
        (entry) => entry.quote_id === quote.quote_id
      );
      if (existingPayment?.status === "PAID") {
        return NextResponse.json({
          hospital_payment: publicHospitalPayment(existingPayment),
        });
      }
      if (existingPayment) {
        if (existingPayment.status === "INITIALIZING") {
          return failure(
            "A Razorpay Route order is already being created for this quotation.",
            409
          );
        }
        if (existingPayment.status !== "CREATED") {
          return NextResponse.json({
            hospital_payment: publicHospitalPayment(existingPayment),
          });
        }
        if (
          existingPayment.amount_minor !== amountMinor ||
          existingPayment.route_account_id !== routeAccountId
        ) {
          return failure(
            "The locked hospital payment terms differ from the existing order. Contact support before retrying.",
            409
          );
        }
        return NextResponse.json(hospitalCheckout(existingPayment, keyId));
      }

      const payment: HospitalTreatmentPayment = {
        payment_record_id: `HOSP-${randomUUID()}`,
        case_id: quote.case_id,
        quote_id: quote.quote_id,
        hospital_id: quote.hospital_id,
        razorpay_order_id: null,
        razorpay_payment_id: null,
        route_account_id: routeAccountId,
        transfer_id: null,
        amount_minor: amountMinor,
        currency: "INR",
        status: "INITIALIZING",
        transfer_status: null,
        settlement_status: null,
        created_at: new Date().toISOString(),
        captured_at: null,
        paid_at: null,
      };
      store.hospitalTreatmentPayments.push(payment);

      let razorpayOrder: {
        id?: unknown;
        amount?: unknown;
        currency?: unknown;
        status?: unknown;
      };
      try {
        const response = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: amountMinor,
            currency: "INR",
            receipt: `LB${randomUUID().replace(/-/g, "")}`,
            partial_payment: false,
            transfers: [
              {
                account: routeAccountId,
                amount: amountMinor,
                currency: "INR",
              },
            ],
            notes: {
              product: "Hospital-confirmed treatment payment",
              quote_id: quote.quote_id,
              hospital_id: quote.hospital_id,
            },
          }),
          cache: "no-store",
        });
        if (!response.ok) {
          store.hospitalTreatmentPayments.splice(
            store.hospitalTreatmentPayments.indexOf(payment),
            1
          );
          console.error("Razorpay Route order creation failed with HTTP", response.status);
          return failure(
            "Razorpay Route could not create the INR order. No hospital payment was taken.",
            502
          );
        }
        razorpayOrder = (await response.json()) as {
          id?: unknown;
          amount?: unknown;
          currency?: unknown;
          status?: unknown;
        };
      } catch (error) {
        store.hospitalTreatmentPayments.splice(
          store.hospitalTreatmentPayments.indexOf(payment),
          1
        );
        throw error;
      }

      if (
        typeof razorpayOrder.id !== "string" ||
        !/^order_[A-Za-z0-9]+$/.test(razorpayOrder.id) ||
        razorpayOrder.amount !== amountMinor ||
        razorpayOrder.currency !== "INR" ||
        razorpayOrder.status !== "created"
      ) {
        store.hospitalTreatmentPayments.splice(
          store.hospitalTreatmentPayments.indexOf(payment),
          1
        );
        console.error("Razorpay returned a Route order with unexpected terms.");
        return failure("Razorpay returned an invalid INR Route order.", 502);
      }

      payment.razorpay_order_id = razorpayOrder.id;
      payment.status = "CREATED";
      auditHospitalPayment(payment, "CREATE_HOSPITAL_TREATMENT_ROUTE_ORDER");
      return NextResponse.json(hospitalCheckout(payment, keyId));
    }

    if (body.action === "verify_checkout") {
      const orderId = body.razorpay_order_id;
      const paymentId = body.razorpay_payment_id;
      const signature = body.razorpay_signature;
      if (
        typeof orderId !== "string" ||
        !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        typeof paymentId !== "string" ||
        !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
        typeof signature !== "string"
      ) {
        return failure("Valid Razorpay order, payment, and signature values are required.", 400);
      }

      const payment = store.platformPayments.find(
        (entry) => entry.razorpay_order_id === orderId
      );
      if (!payment) return failure("Payment order not found.", 404);
      if (payment.razorpay_order_id !== orderId) {
        return failure("Payment order does not match the stored order.", 409);
      }

      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        return failure("Razorpay payment verification is not configured.", 503);
      }
      if (
        !hasValidCheckoutSignature(
          payment.razorpay_order_id,
          paymentId,
          signature,
          keySecret
        )
      ) {
        return failure("Razorpay payment signature verification failed.", 401);
      }
      if (
        payment.status === "PAID" &&
        payment.razorpay_payment_id === paymentId
      ) {
        return NextResponse.json({ payment: publicPayment(payment) });
      }
      if (payment.status === "PAID") {
        return failure("This order has already been paid with a different payment.", 409);
      }
      if (payment.status !== "CREATED") {
        return failure("This payment order is not ready for verification.", 409);
      }

      const response = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          },
          cache: "no-store",
        }
      );
      if (!response.ok) {
        console.error("Razorpay payment lookup failed with HTTP", response.status);
        return failure("Razorpay could not verify the payment status.", 502);
      }

      const razorpayPayment = (await response.json()) as {
        id?: unknown;
        order_id?: unknown;
        amount?: unknown;
        currency?: unknown;
        status?: unknown;
        captured?: unknown;
      };
      if (
        razorpayPayment.id !== paymentId ||
        razorpayPayment.order_id !== payment.razorpay_order_id ||
        razorpayPayment.amount !== payment.amount_minor ||
        razorpayPayment.currency !== payment.currency ||
        razorpayPayment.status !== "captured" ||
        razorpayPayment.captured !== true
      ) {
        return failure(
          "Razorpay has not confirmed a captured $450 USD payment for this order.",
          409
        );
      }

      payment.status = "PAID";
      payment.razorpay_payment_id = paymentId;
      payment.paid_at = new Date().toISOString();
      appendAuditEntry({
        grant_id: null,
        case_id: payment.case_id,
        actor_id:
          store.cases.find((entry) => entry.case_id === payment.case_id)
            ?.patient_id ?? "patient",
        actor_role: "PATIENT",
        action: "VERIFY_CAPTURED_FACILITATION_PAYMENT",
        resource_id: payment.payment_record_id,
      });

      return NextResponse.json({ payment: publicPayment(payment) });
    }

    if (body.action === "verify_hospital_checkout") {
      const orderId = body.razorpay_order_id;
      const paymentId = body.razorpay_payment_id;
      const signature = body.razorpay_signature;
      if (
        typeof orderId !== "string" ||
        !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        typeof paymentId !== "string" ||
        !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
        typeof signature !== "string"
      ) {
        return failure(
          "Valid Razorpay hospital order, payment, and signature values are required.",
          400
        );
      }

      const payment = store.hospitalTreatmentPayments.find(
        (entry) => entry.razorpay_order_id === orderId
      );
      if (!payment) return failure("Hospital payment order not found.", 404);
      const quote = getLockedQuote(payment.quote_id);
      if (
        !quote ||
        quote.case_id !== payment.case_id ||
        quote.hospital_id !== payment.hospital_id
      ) {
        return failure("The hospital payment no longer matches a current Price Lock.", 409);
      }
      const platformPayment = store.platformPayments.find(
        (entry) =>
          entry.case_id === payment.case_id &&
          entry.quote_id === payment.quote_id &&
          entry.hospital_id === payment.hospital_id &&
          entry.status === "PAID"
      );
      if (!platformPayment) {
        return failure(
          "The verified LuminBridge platform fee is required before hospital payment verification.",
          402
        );
      }

      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret) {
        return failure("Razorpay hospital payment verification is not configured.", 503);
      }
      if (!payment.razorpay_order_id) {
        return failure("The hospital payment order is not ready for verification.", 409);
      }
      if (
        !hasValidCheckoutSignature(
          payment.razorpay_order_id,
          paymentId,
          signature,
          keySecret
        )
      ) {
        return failure("Razorpay hospital payment signature verification failed.", 401);
      }
      if (
        payment.razorpay_payment_id &&
        payment.razorpay_payment_id !== paymentId
      ) {
        return failure("This hospital order is already associated with another payment.", 409);
      }
      if (payment.status === "PAID") {
        return NextResponse.json({
          hospital_payment: publicHospitalPayment(payment),
        });
      }
      if (payment.status === "INITIALIZING") {
        return failure("The hospital payment order is not ready for verification.", 409);
      }

      payment.razorpay_payment_id = paymentId;
      if (payment.status === "CREATED") {
        payment.status = "VERIFY_PENDING";
      }
      try {
        await refreshHospitalRouteStatus(payment, keyId, keySecret);
      } catch (error) {
        console.error("Razorpay Route payment verification failed:", error);
        return failure(
          error instanceof Error
            ? error.message
            : "Razorpay could not verify the hospital transfer.",
          502
        );
      }
      return NextResponse.json({
        hospital_payment: publicHospitalPayment(payment),
      });
    }

    return failure("Unsupported payment action.", 400);
  } catch (error) {
    console.error("API /api/payments error:", error);
    return failure("Payment could not be completed. Please retry or contact support.", 500);
  }
}
