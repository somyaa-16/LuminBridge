"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, MapPin, Search } from "lucide-react";
import type {
  HospitalQuoteRequest,
  MedicalCase,
  PassportField,
  SourceDocument,
} from "@/lib/types";
import { ConsultationWorkspace } from "./ConsultationWorkspace";
import {
  HOSPITAL_CITIES,
  HOSPITAL_DIRECTORY,
} from "@/lib/hospital-directory";

interface HospitalDiscoveryTabProps {
  medicalCase: MedicalCase;
  fields: PassportField[];
  documents: SourceDocument[];
  quotes: HospitalQuoteRequest[];
  busy: boolean;
  onRequestQuote: (hospitalId: string) => Promise<void>;
  onLockQuote: (quoteId: string) => Promise<void>;
}

function formatCurrency(value: number, currency: string): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function statusLabel(quote: HospitalQuoteRequest) {
  if (quote.status === "REQUESTED") return "Request recorded";
  if (quote.status === "CONFIRMED") return "Hospital confirmed";
  if (quote.status === "PRICE_LOCKED") return "Price locked";
  if (quote.status === "DECLINED") return "No quote provided";
  return "Quote expired";
}

function latestQuoteFor(
  quotes: HospitalQuoteRequest[],
  hospitalId: string
): HospitalQuoteRequest | null {
  return (
    quotes
      .filter((quote) => quote.hospital_id === hospitalId)
      .sort(
        (left, right) =>
          Date.parse(right.requested_at) - Date.parse(left.requested_at)
      )[0] ?? null
  );
}

const ILLUSTRATIVE_ESTIMATES: Record<
  string,
  { india_inr: [number, number]; india_usd: [number, number]; united_states_usd: [number, number] }
> = {
  "Total Knee Replacement (TKA)": {
    india_inr: [300_000, 650_000],
    india_usd: [3_500, 7_500],
    united_states_usd: [30_000, 60_000],
  },
  "Cardiac Bypass Surgery (CABG)": {
    india_inr: [500_000, 1_000_000],
    india_usd: [6_000, 12_000],
    united_states_usd: [75_000, 200_000],
  },
  "Spinal Fusion / Microdiscectomy": {
    india_inr: [250_000, 750_000],
    india_usd: [3_000, 9_000],
    united_states_usd: [20_000, 100_000],
  },
  "Total Hip Replacement (THR)": {
    india_inr: [350_000, 750_000],
    india_usd: [4_000, 9_000],
    united_states_usd: [25_000, 60_000],
  },
  "Living Donor Liver Transplant": {
    india_inr: [2_000_000, 4_000_000],
    india_usd: [24_000, 48_000],
    united_states_usd: [500_000, 1_000_000],
  },
  "Bilateral Femto-Laser Cataract Surgery": {
    india_inr: [40_000, 150_000],
    india_usd: [500, 1_800],
    united_states_usd: [3_000, 7_000],
  },
};

function formatRange(
  range: [number, number],
  currency: "INR" | "USD"
): string {
  return `${formatCurrency(range[0], currency)}–${formatCurrency(range[1], currency)}`;
}

function quoteTotal(
  quote: HospitalQuoteRequest,
  currency: "INR" | "USD"
): number | null {
  const packageAmount =
    currency === "INR" ? quote.hospital_amount_inr : quote.hospital_amount_usd;
  if (packageAmount === null) return null;
  return (
    packageAmount +
    (quote.additional_charges ?? []).reduce(
      (total, charge) =>
        total + (currency === "INR" ? charge.amount_inr : charge.amount_usd),
      0
    )
  );
}

export function HospitalDiscoveryTab({
  medicalCase,
  fields,
  documents,
  quotes,
  busy,
  onRequestQuote,
  onLockQuote,
}: HospitalDiscoveryTabProps) {
  const [city, setCity] = useState<(typeof HOSPITAL_CITIES)[number]>(
    "All cities"
  );
  const [search, setSearch] = useState("");

  const condition =
    fields.find((field) => field.field_key === "medical_condition")
      ?.extracted_value.condition ??
    fields.find((field) => field.field_key === "uploaded_clinical_note")
      ?.extracted_value.summary ??
    "Not provided";
  const confirmedQuotes = quotes.filter(
    (quote) =>
      ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
      quote.hospital_amount_inr !== null &&
      quote.hospital_amount_usd !== null
  );
  const lockedQuote =
    quotes.find((quote) => quote.status === "PRICE_LOCKED") ?? null;
  const illustrativeEstimate =
    ILLUSTRATIVE_ESTIMATES[medicalCase.target_procedure] ?? null;

  const hospitals = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return HOSPITAL_DIRECTORY.filter((hospital) => {
      const matchesCity = city === "All cities" || hospital.city === city;
      const searchableText = [
        hospital.name,
        hospital.city,
        hospital.locality,
        hospital.facilityType,
        ...hospital.specialtyAreas,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return matchesCity && (!query || searchableText.includes(query));
    });
  }, [city, search]);

  return (
    <div className="lb-discovery">
      <header className="lb-discovery-hero">
        <div>
          <p className="lb-discovery-eyebrow">Hospital discovery</p>
          <h1>
            Compare care.
            <span>Choose with clarity.</span>
          </h1>
          <p className="lb-discovery-intro">
            Compare hospitals and request a confirmed price for your treatment.
          </p>
        </div>
        <aside className="lb-request-brief">
          <span>Your treatment</span>
          <strong>{medicalCase.target_procedure}</strong>
          <p>{condition}</p>
        </aside>
      </header>

      <section className="lb-price-context" aria-label="Treatment cost comparison">
        <div>
          <span>India · illustrative estimate</span>
          <strong>
            {illustrativeEstimate
              ? formatRange(illustrativeEstimate.india_inr, "INR")
              : "Not available"}
          </strong>
          <p>{illustrativeEstimate
            ? `${formatRange(illustrativeEstimate.india_usd, "USD")} · example only`
            : "No illustrative range is available for this procedure."}</p>
        </div>
        <div>
          <span>United States · illustrative comparison</span>
          <strong>
            {illustrativeEstimate
              ? formatRange(illustrativeEstimate.united_states_usd, "USD")
              : "Not available"}
          </strong>
          <p>Example only · not a comparable hospital quote.</p>
        </div>
        <div>
          <span>Platform fee</span>
          <strong>$450 USD</strong>
          <p>Separate from hospital charges · $0 hospital commission.</p>
        </div>
      </section>
      <p className="lb-price-disclaimer">
        Illustrative ranges are demo examples, not sourced prices, hospital
        quotations, or treatment availability. {confirmedQuotes.length}{" "}
        provider-confirmed quote{confirmedQuotes.length === 1 ? "" : "s"}{" "}
        {confirmedQuotes.length === 1 ? "is" : "are"} shown in the hospital list.
        Request a quote for a real price.
      </p>

      <div className="lb-discovery-controls">
        <label className="lb-hospital-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search hospitals</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search hospitals, cities, or specialties"
          />
        </label>
        <label className="lb-city-filter">
          <span>City</span>
          <select
            value={city}
            onChange={(event) =>
              setCity(event.target.value as (typeof HOSPITAL_CITIES)[number])
            }
          >
            {HOSPITAL_CITIES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <p>
          {hospitals.length} {hospitals.length === 1 ? "hospital" : "hospitals"}
        </p>
      </div>

      <div className="lb-directory-heading">
        <span>Hospital</span>
        <span>Confirmed hospital price</span>
        <span>Your next step</span>
      </div>

      <div className="lb-hospital-list">
        {hospitals.map((hospital) => {
          const quote = latestQuoteFor(quotes, hospital.id);
          const hasConfirmedQuote =
            quote &&
            ["CONFIRMED", "PRICE_LOCKED"].includes(quote.status) &&
            quote.hospital_amount_inr !== null &&
            quote.hospital_amount_usd !== null;
          const canRequest =
            !quote ||
            quote.status === "DECLINED" ||
            quote.status === "EXPIRED";
          const canLock =
            quote?.status === "CONFIRMED" &&
            quote.surgeon_reviewed &&
            !quotes.some((item) => item.status === "PRICE_LOCKED");

          return (
            <article className="lb-hospital-row" key={hospital.id}>
              <div className="lb-hospital-identity">
                <div>
                  <h2>{hospital.name}</h2>
                  <p>
                    <MapPin aria-hidden="true" />
                    {hospital.locality} · {hospital.city}
                  </p>
                  <span className="lb-hospital-type">{hospital.facilityType}</span>
                  <span className="lb-hospital-specialties">
                    {hospital.specialtyAreas.join(" · ")}
                  </span>
                  <a
                    href={hospital.officialUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Official website <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>

              <div className="lb-price-pair">
                {hasConfirmedQuote ? (
                  <>
                    <strong>
                      {formatCurrency(quoteTotal(quote, "INR")!, "INR")}
                    </strong>
                    <strong>
                      {formatCurrency(quoteTotal(quote, "USD")!, "USD")}
                    </strong>
                    <span>{statusLabel(quote)}</span>
                    <details className="lb-quote-terms">
                      <summary>Price details</summary>
                      <p>
                        Package: {formatCurrency(quote.hospital_amount_inr!, "INR")} ·{" "}
                        {formatCurrency(quote.hospital_amount_usd!, "USD")}
                      </p>
                      {quote.additional_charges?.map((charge) => (
                        <p key={`${quote.quote_id}:${charge.label}`}>
                          {charge.label}: {formatCurrency(charge.amount_inr, "INR")} ·{" "}
                          {formatCurrency(charge.amount_usd, "USD")}
                        </p>
                      ))}
                      <p>
                        Valid until{" "}
                        {quote.valid_until
                          ? new Date(quote.valid_until).toLocaleDateString()
                          : "not provided"}
                      </p>
                      <p>
                        Includes:{" "}
                        {quote.inclusions.length
                          ? quote.inclusions.join("; ")
                          : "Not provided"}
                      </p>
                      <p>
                        Excludes:{" "}
                        {quote.exclusions.length
                          ? quote.exclusions.join("; ")
                          : "Not provided"}
                      </p>
                      {quote.confirmation_reference && (
                        <p>Hospital reference: {quote.confirmation_reference}</p>
                      )}
                    </details>
                  </>
                ) : (
                  <>
                    <strong>INR —</strong>
                    <strong>USD —</strong>
                    <span>
                      {quote ? statusLabel(quote) : "Quote required"}
                    </span>
                  </>
                )}
              </div>

              <div className="lb-hospital-actions">
                {canRequest ? (
                  <button
                    type="button"
                    className="lb-request-quote-button"
                    disabled={busy}
                    onClick={() => void onRequestQuote(hospital.id)}
                  >
                    Request a Quote
                  </button>
                ) : (
                  <span className="lb-quote-status-chip">
                    {statusLabel(quote)}
                  </span>
                )}
                {quote?.status === "PRICE_LOCKED" ? (
                  <span className="lb-locked-label">Price locked</span>
                ) : (
                  <button
                    type="button"
                    className="lb-price-lock-button"
                    disabled={!canLock || busy}
                    title={
                      canLock
                        ? "Lock this confirmed hospital price"
                        : "Available after hospital confirmation and clinician review"
                    }
                    onClick={() => {
                      if (quote) void onLockQuote(quote.quote_id);
                    }}
                  >
                    Price Lock
                  </button>
                )}
                {quote?.status === "CONFIRMED" && !quote.surgeon_reviewed && (
                  <span className="lb-price-lock-note">
                    Available after clinician review
                  </span>
                )}
              </div>
            </article>
          );
        })}
        {hospitals.length === 0 && (
          <div className="lb-empty-directory">
            <h2>No hospitals found</h2>
            <p>Try a different city or specialty.</p>
          </div>
        )}
      </div>

      <p className="lb-directory-footnote">
        Directory listings do not confirm treatment availability. The hospital
        must confirm its services and prices for your case.
      </p>

      {lockedQuote && (
        <ConsultationWorkspace
          medicalCase={medicalCase}
          quote={lockedQuote}
          documents={documents}
        />
      )}
    </div>
  );
}
