import type { HospitalTreatmentPayment } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function getHospitalRouteAccountId(hospitalId: string): string | null {
  if (process.env.HOSPITAL_TREATMENT_PAYMENTS_ENABLED !== "true") {
    return null;
  }
  const configuredHospitalId =
    process.env.HOSPITAL_RAZORPAY_ROUTE_HOSPITAL_ID;
  const accountId = process.env.HOSPITAL_RAZORPAY_ROUTE_LINKED_ACCOUNT_ID;
  return configuredHospitalId === hospitalId &&
    accountId &&
    /^acc_[A-Za-z0-9]+$/.test(accountId)
    ? accountId
    : null;
}

export async function verifyHospitalRouteSettlement(
  payment: HospitalTreatmentPayment
): Promise<boolean> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (
    !keyId ||
    !keySecret ||
    !payment.razorpay_payment_id ||
    payment.currency !== "INR"
  ) {
    return false;
  }

  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.razorpay_payment_id)}/transfers`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    console.error("Razorpay Route settlement lookup failed with HTTP", response.status);
    throw new Error("Razorpay could not verify the hospital transfer settlement.");
  }

  const collection = (await response.json()) as { items?: unknown };
  if (!Array.isArray(collection.items) || collection.items.length !== 1) {
    return false;
  }
  const transfer = collection.items[0];
  return (
    isRecord(transfer) &&
    transfer.recipient === payment.route_account_id &&
    transfer.amount === payment.amount_minor &&
    transfer.currency === payment.currency &&
    transfer.status === "processed" &&
    transfer.settlement_status === "settled"
  );
}
