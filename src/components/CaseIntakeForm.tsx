"use client";

import { useState } from "react";
import { FileText, ShieldCheck } from "lucide-react";

export interface CaseIntakePayload {
  patient_name: string;
  age_years: number;
  sex_at_birth: string;
  home_country: string;
  target_procedure: string;
  medical_condition: string;
  medical_history: string;
  medications: string;
  allergies: string;
  clinical_notes?: string;
}

interface CaseIntakeFormProps {
  busy: boolean;
  onSubmit: (payload: CaseIntakePayload) => Promise<void>;
  error: string | null;
}

const procedures = [
  "Total Knee Replacement (TKA)",
  "Cardiac Bypass Surgery (CABG)",
  "Spinal Fusion / Microdiscectomy",
  "Total Hip Replacement (THR)",
  "Living Donor Liver Transplant",
  "Bilateral Femto-Laser Cataract Surgery",
];

export function CaseIntakeForm({
  busy,
  onSubmit,
  error,
}: CaseIntakeFormProps) {
  const [patientName, setPatientName] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  const [country, setCountry] = useState("");
  const [condition, setCondition] = useState("");
  const [procedure, setProcedure] = useState("");
  const [history, setHistory] = useState("");
  const [medications, setMedications] = useState("");
  const [allergies, setAllergies] = useState("");
  const [reportNotes, setReportNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setValidationError(null);

    if (
      !patientName.trim() ||
      !age ||
      !sex ||
      !country.trim() ||
      !condition.trim() ||
      !procedure
    ) {
      setValidationError(
        "Complete the required identity, country, condition, and surgery fields."
      );
      return;
    }

    const parsedAge = Number(age);
    if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      setValidationError("Age must be a whole number between 1 and 120.");
      return;
    }

    await onSubmit({
      patient_name: patientName.trim(),
      age_years: parsedAge,
      sex_at_birth: sex,
      home_country: country.trim(),
      target_procedure: procedure,
      medical_condition: condition.trim(),
      medical_history: history.trim(),
      medications: medications.trim(),
      allergies: allergies.trim(),
      clinical_notes: reportNotes.trim() || undefined,
    });
  };

  return (
    <div className="lb-intake">
      <div className="lb-intake-hero">
        <div>
          <p className="lb-intake-kicker">01 / Build your case passport</p>
          <h1>
            Start with your story.
            <span>Your details, in one place.</span>
          </h1>
        </div>
        <div className="lb-intake-trust">
          <ShieldCheck />
          <div>
            <strong>Patient-controlled</strong>
            <span>Nothing is shared without consent</span>
          </div>
        </div>
      </div>

      {(validationError || error) && (
        <div className="lb-intake-error" role="alert">
          {validationError || error}
        </div>
      )}

      <form className="lb-intake-form" onSubmit={submit}>
        <section>
          <div className="lb-intake-section">
            <span>01</span>
            <div>
              <h2>Patient identity</h2>
              <p>Used to create your Case Passport.</p>
            </div>
          </div>
          <div className="lb-intake-grid three">
            <label>
              <span>Full name *</span>
              <input
                value={patientName}
                onChange={(event) => setPatientName(event.target.value)}
                placeholder="Your legal or preferred name"
                autoComplete="name"
                required
              />
            </label>
            <label>
              <span>Age *</span>
              <input
                value={age}
                onChange={(event) => setAge(event.target.value)}
                placeholder="e.g. 46"
                type="number"
                min="1"
                max="120"
                required
              />
            </label>
            <label>
              <span>Sex at birth *</span>
              <select
                value={sex}
                onChange={(event) => setSex(event.target.value)}
                required
              >
                <option value="">Select</option>
                <option>Female</option>
                <option>Male</option>
                <option>Intersex</option>
                <option>Prefer not to say</option>
              </select>
            </label>
          </div>
          <div className="lb-intake-grid one">
            <label>
              <span>Country of residence *</span>
              <input
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                placeholder="e.g. United Kingdom"
                autoComplete="country-name"
                required
              />
            </label>
          </div>
        </section>

        <section>
          <div className="lb-intake-section">
            <span>02</span>
            <div>
              <h2>Care request</h2>
              <p>Used to find hospitals and request a price.</p>
            </div>
          </div>
          <div className="lb-intake-grid two">
            <label>
              <span>Medical condition *</span>
              <textarea
                value={condition}
                onChange={(event) => setCondition(event.target.value)}
                placeholder="Describe your diagnosed or suspected condition"
                rows={4}
                required
              />
            </label>
            <label>
              <span>Required surgery / procedure *</span>
              <select
                value={procedure}
                onChange={(event) => setProcedure(event.target.value)}
                required
              >
                <option value="">Select a procedure</option>
                {procedures.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section>
          <div className="lb-intake-section">
            <span>03</span>
            <div>
              <h2>Medical context</h2>
              <p>Include only information you are comfortable sharing.</p>
            </div>
          </div>
          <div className="lb-intake-grid two">
            <label>
              <span>Medical history</span>
              <textarea
                value={history}
                onChange={(event) => setHistory(event.target.value)}
                placeholder="Previous conditions, surgeries, or diagnoses"
                rows={4}
              />
            </label>
            <label>
              <span>Current medications</span>
              <textarea
                value={medications}
                onChange={(event) => setMedications(event.target.value)}
                placeholder="Names, doses, and frequency"
                rows={4}
              />
            </label>
          </div>
          <div className="lb-intake-grid one">
            <label>
              <span>Allergies</span>
              <input
                value={allergies}
                onChange={(event) => setAllergies(event.target.value)}
                placeholder="Drug, food, implant, or environmental allergies"
              />
            </label>
          </div>
        </section>

        <section>
          <div className="lb-intake-section">
            <span>04</span>
            <div>
              <h2>Report details</h2>
              <p>Optional · add key information from your reports.</p>
            </div>
          </div>
          <label>
            <span className="lb-intake-field-label">Notes from a report</span>
            <textarea
              value={reportNotes}
              onChange={(event) => setReportNotes(event.target.value)}
              placeholder="Paste or summarize details you want included."
              maxLength={5000}
              rows={4}
            />
          </label>
          <p className="lb-upload-note">
            Report files are not attached in this version. Add only information
            you want included in your Case Passport.
          </p>
        </section>

        <div className="lb-intake-submit">
          <div>
            <FileText />
            <p>
              Your information is not a medical assessment. You choose what to
              share.
            </p>
          </div>
          <button type="submit" disabled={busy}>
            {busy ? "Creating passport…" : "Create my Case Passport"}
          </button>
        </div>
      </form>
    </div>
  );
}
