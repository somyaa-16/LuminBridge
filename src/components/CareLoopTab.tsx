"use client";

import Image from "next/image";
import { useMemo, useState, type FormEvent } from "react";
import { CalendarDays, Download, FileJson, ImagePlus } from "lucide-react";
import type { ClinicalHandoffPackage } from "@/lib/fhir-handoff";
import type {
  CheckinSubmission,
  EmotionalWellbeingOption,
  EscalationEvaluation,
  MedicalCase,
  MedicationAdherenceOption,
  MobilityStatusOption,
  NutritionStatusOption,
  PhysiotherapyStatusOption,
  SleepQualityOption,
  WoundStatusOption,
} from "@/lib/types";
import { EmergencyBanner } from "./EmergencyBanner";

interface CareLoopTabProps {
  medicalCase: MedicalCase;
  checkins: CheckinSubmission[];
  busy: boolean;
  onSubmitCheckin: (payload: {
    case_id: string;
    milestone_day: number;
    temp_c: number;
    pain_score: number;
    heart_rate_bpm?: number;
    spo2_pct?: number;
    wound_status?: WoundStatusOption;
    mobility_status?: MobilityStatusOption;
    medication_adherence?: MedicationAdherenceOption;
    discomfort_notes?: string;
    unusual_symptoms?: string;
    medication_side_effects?: string;
    activity_notes?: string;
    sleep_quality?: SleepQualityOption;
    nutrition_status?: NutritionStatusOption;
    emotional_wellbeing?: EmotionalWellbeingOption;
    physiotherapy_status?: PhysiotherapyStatusOption;
    recovery_milestone?: string;
    follow_up_appointment_at?: string | null;
    reminder_at?: string | null;
    reminder_note?: string;
    patient_requested_attention: boolean;
    wound_photo?: File | null;
    wound_redness_expanding: boolean;
    shortness_of_breath: boolean;
    unusual_symptoms_reported: boolean;
    medication_side_effects_reported: boolean;
  }) => Promise<EscalationEvaluation | null>;
  onGenerateHandoff: (caseId: string) => Promise<ClinicalHandoffPackage | null>;
}

function toIsoDate(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatOption(value?: string) {
  return value || "Not recorded";
}

export function CareLoopTab({
  medicalCase,
  checkins,
  busy,
  onSubmitCheckin,
  onGenerateHandoff,
}: CareLoopTabProps) {
  const [milestoneDay, setMilestoneDay] = useState("");
  const [tempC, setTempC] = useState("");
  const [painScore, setPainScore] = useState("");
  const [heartRate, setHeartRate] = useState("");
  const [spo2, setSpo2] = useState("");
  const [woundStatus, setWoundStatus] = useState<WoundStatusOption | "">("");
  const [woundRedness, setWoundRedness] = useState(false);
  const [shortnessOfBreath, setShortnessOfBreath] = useState(false);
  const [mobility, setMobility] = useState<MobilityStatusOption | "">("");
  const [medicationAdherence, setMedicationAdherence] =
    useState<MedicationAdherenceOption | "">("");
  const [discomfortNotes, setDiscomfortNotes] = useState("");
  const [unusualSymptoms, setUnusualSymptoms] = useState("");
  const [medicationSideEffects, setMedicationSideEffects] = useState("");
  const [activityNotes, setActivityNotes] = useState("");
  const [sleepQuality, setSleepQuality] = useState<SleepQualityOption | "">("");
  const [nutrition, setNutrition] = useState<NutritionStatusOption | "">("");
  const [wellbeing, setWellbeing] = useState<EmotionalWellbeingOption | "">("");
  const [physiotherapy, setPhysiotherapy] =
    useState<PhysiotherapyStatusOption | "">("");
  const [recoveryMilestone, setRecoveryMilestone] = useState("");
  const [followUpAt, setFollowUpAt] = useState("");
  const [reminderAt, setReminderAt] = useState("");
  const [reminderNote, setReminderNote] = useState("");
  const [requestAttention, setRequestAttention] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [latestEvaluation, setLatestEvaluation] =
    useState<EscalationEvaluation | null>(null);
  const [handoff, setHandoff] =
    useState<ClinicalHandoffPackage | null>(null);

  const reminders = useMemo(
    () =>
      checkins
        .flatMap((checkin) => [
          checkin.follow_up_appointment_at
            ? {
                id: `${checkin.checkin_id}-follow-up`,
                at: checkin.follow_up_appointment_at,
                label: "Follow-up appointment",
            note: "",
              }
            : null,
          checkin.reminder_at
            ? {
                id: `${checkin.checkin_id}-reminder`,
                at: checkin.reminder_at,
                label: "Recovery reminder",
                note: checkin.reminder_note || "Patient reminder",
              }
            : null,
        ])
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((left, right) => Date.parse(left.at) - Date.parse(right.at)),
    [checkins]
  );

  const submitCheckin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPhotoError(null);
    const evaluation = await onSubmitCheckin({
      case_id: medicalCase.case_id,
      milestone_day: Number(milestoneDay),
      temp_c: Number(tempC),
      pain_score: Number(painScore),
      heart_rate_bpm: heartRate ? Number(heartRate) : undefined,
      spo2_pct: spo2 ? Number(spo2) : undefined,
      wound_status: woundStatus || undefined,
      wound_redness_expanding: woundRedness,
      shortness_of_breath: shortnessOfBreath,
      mobility_status: mobility || undefined,
      medication_adherence: medicationAdherence || undefined,
      discomfort_notes: discomfortNotes.trim() || undefined,
      unusual_symptoms: unusualSymptoms.trim() || undefined,
      medication_side_effects: medicationSideEffects.trim() || undefined,
      activity_notes: activityNotes.trim() || undefined,
      sleep_quality: sleepQuality || undefined,
      nutrition_status: nutrition || undefined,
      emotional_wellbeing: wellbeing || undefined,
      physiotherapy_status: physiotherapy || undefined,
      recovery_milestone: recoveryMilestone.trim() || undefined,
      follow_up_appointment_at: toIsoDate(followUpAt),
      reminder_at: toIsoDate(reminderAt),
      reminder_note: reminderNote.trim() || undefined,
      patient_requested_attention: requestAttention,
      wound_photo: photo,
      unusual_symptoms_reported: Boolean(unusualSymptoms.trim()),
      medication_side_effects_reported: Boolean(medicationSideEffects.trim()),
    });
    setLatestEvaluation(evaluation);
    if (evaluation) setPhoto(null);
  };

  const selectPhoto = (file: File | undefined) => {
    setPhotoError(null);
    if (!file) {
      setPhoto(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoError("Choose a JPEG, PNG, or WebP image.");
      setPhoto(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError("Recovery photos must be 5 MB or smaller.");
      setPhoto(null);
      return;
    }
    setPhoto(file);
  };

  const downloadJson = () => {
    if (!handoff) return;
    const blob = new Blob([JSON.stringify(handoff.fhir_r4_bundle, null, 2)], {
      type: "application/fhir+json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `luminbridge-${medicalCase.case_id}-fhir-r4.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const inputClass =
    "mt-1.5 w-full rounded-lg border border-[#E4E4DF] bg-[#FAF9F6] px-3 py-2 text-sm text-[#141715]";
  const selectClass =
    "mt-1.5 w-full rounded-lg border border-[#E4E4DF] bg-[#FAF9F6] px-3 py-2 text-xs text-[#141715]";

  return (
    <div className="space-y-8">
      <header className="grid gap-6 border-b border-[#dfe4dc] pb-7 md:grid-cols-[1fr_260px] md:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#667169]">
            Recovery support
          </p>
          <h1 className="mt-3 max-w-3xl font-serif text-5xl leading-[0.94] font-medium tracking-tight text-[#102019] md:text-6xl">
            Recovery, without
            <span className="block italic text-[#173e32]">the distance.</span>
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#525855]">
            Keep recovery updates, reminders, and follow-ups together.
          </p>
        </div>
      </header>

      <EmergencyBanner />

      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <form
            onSubmit={(event) => void submitCheckin(event)}
            className="space-y-6 rounded-xl border border-[#E4E4DF] bg-white p-6"
          >
            <div className="border-b border-[#E4E4DF] pb-4">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#667169]">
                Recovery check-in
              </span>
              <h2 className="mt-2 font-serif text-2xl font-medium text-[#102019]">
                How are you today?
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[#525855]">
                Your update is saved in your recovery history. It does not
                replace care from your clinician.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <p className="col-span-full text-sm font-semibold text-[#173e32]">
                Progress and vital signs
              </p>
              <label className="text-xs font-medium text-[#525855]">
                Day since surgery
                <input
                  type="number"
                  min="0"
                  max="3650"
                  required
                  value={milestoneDay}
                  onChange={(event) => setMilestoneDay(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Temperature (°C)
                <input
                  type="number"
                  min="34"
                  max="42"
                  step="0.1"
                  required
                  value={tempC}
                  onChange={(event) => setTempC(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Pain (0–10)
                <select
                  required
                  value={painScore}
                  onChange={(event) => setPainScore(event.target.value)}
                  className={selectClass}
                >
                  <option value="">Select a level</option>
                  {Array.from({ length: 11 }, (_, index) => (
                    <option key={index} value={index}>{index}</option>
                  ))}
                </select>
              </label>
              <p className="col-span-full mt-2 text-sm font-semibold text-[#173e32]">
                Recovery details
              </p>
              <label className="text-xs font-medium text-[#525855]">
                Wound healing / swelling
                <select
                  value={woundStatus}
                  onChange={(event) =>
                    setWoundStatus(event.target.value as WoundStatusOption | "")
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Clean &amp; Dry</option>
                  <option>Mild Swelling</option>
                  <option>Increasing Swelling</option>
                  <option>Expanding Redness / Warmth</option>
                  <option>Fluid / Pus Drainage</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Medication adherence
                <select
                  value={medicationAdherence}
                  onChange={(event) =>
                    setMedicationAdherence(
                      event.target.value as MedicationAdherenceOption | ""
                    )
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Taking all prescribed meds</option>
                  <option>Missed doses</option>
                  <option>Experiencing side effects</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Mobility
                <select
                  value={mobility}
                  onChange={(event) =>
                    setMobility(event.target.value as MobilityStatusOption | "")
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Improving as expected</option>
                  <option>Stiff / Limited</option>
                  <option>Unable to bear weight</option>
                </select>
              </label>
              <p className="col-span-full mt-2 text-sm font-semibold text-[#173e32]">
                Sleep and well-being
              </p>
              <label className="text-xs font-medium text-[#525855]">
                Sleep
                <select
                  value={sleepQuality}
                  onChange={(event) =>
                    setSleepQuality(event.target.value as SleepQualityOption | "")
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Restful</option>
                  <option>Interrupted</option>
                  <option>Poor</option>
                  <option>Prefer not to say</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Nutrition
                <select
                  value={nutrition}
                  onChange={(event) =>
                    setNutrition(event.target.value as NutritionStatusOption | "")
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Eating as usual</option>
                  <option>Reduced appetite</option>
                  <option>Difficulty eating</option>
                  <option>Prefer not to say</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Emotional well-being
                <select
                  value={wellbeing}
                  onChange={(event) =>
                    setWellbeing(
                      event.target.value as EmotionalWellbeingOption | ""
                    )
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Doing well</option>
                  <option>Feeling stressed</option>
                  <option>Feeling low</option>
                  <option>Prefer not to say</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Physiotherapy progress
                <select
                  value={physiotherapy}
                  onChange={(event) =>
                    setPhysiotherapy(
                      event.target.value as PhysiotherapyStatusOption | ""
                    )
                  }
                  className={selectClass}
                >
                  <option value="">Not recorded</option>
                  <option>Not started</option>
                  <option>Progressing</option>
                  <option>Missed a session</option>
                  <option>Finding exercises difficult</option>
                  <option>Prefer not to say</option>
                </select>
              </label>
              <p className="col-span-full mt-2 text-sm font-semibold text-[#173e32]">
                Optional readings
              </p>
              <label className="text-xs font-medium text-[#525855]">
                Optional · resting pulse (bpm)
                <input
                  type="number"
                  min="20"
                  max="250"
                  value={heartRate}
                  onChange={(event) => setHeartRate(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Optional · oxygen reading (%)
                <input
                  type="number"
                  min="50"
                  max="100"
                  value={spo2}
                  onChange={(event) => setSpo2(event.target.value)}
                  className={inputClass}
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <h3 className="sm:col-span-2 text-sm font-semibold text-[#173e32]">
                Symptoms and notes
              </h3>
              <label className="text-xs font-medium text-[#525855]">
                Pain / discomfort notes
                <textarea
                  maxLength={1000}
                  value={discomfortNotes}
                  onChange={(event) => setDiscomfortNotes(event.target.value)}
                  className={`${inputClass} min-h-20 resize-y`}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Medication side effects (if any)
                <textarea
                  maxLength={1000}
                  value={medicationSideEffects}
                  onChange={(event) => setMedicationSideEffects(event.target.value)}
                  className={`${inputClass} min-h-20 resize-y`}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Unusual symptoms (if any)
                <textarea
                  maxLength={2000}
                  value={unusualSymptoms}
                  onChange={(event) => setUnusualSymptoms(event.target.value)}
                  className={`${inputClass} min-h-20 resize-y`}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Physical activity notes
                <textarea
                  maxLength={1000}
                  value={activityNotes}
                  onChange={(event) => setActivityNotes(event.target.value)}
                  className={`${inputClass} min-h-20 resize-y`}
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <h3 className="sm:col-span-2 text-sm font-semibold text-[#173e32]">
                Milestones and next steps
              </h3>
              <label className="text-xs font-medium text-[#525855]">
                Recovery milestone
                <input
                  maxLength={200}
                  value={recoveryMilestone}
                  onChange={(event) => setRecoveryMilestone(event.target.value)}
                  placeholder="Optional milestone reached"
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Follow-up appointment
                <input
                  type="datetime-local"
                  value={followUpAt}
                  onChange={(event) => setFollowUpAt(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                In-app reminder date and time
                <input
                  type="datetime-local"
                  value={reminderAt}
                  onChange={(event) => setReminderAt(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="text-xs font-medium text-[#525855]">
                Reminder note
                <input
                  maxLength={300}
                  required={Boolean(reminderAt)}
                  value={reminderNote}
                  onChange={(event) => setReminderNote(event.target.value)}
                  placeholder="Add a note when setting a reminder"
                  className={inputClass}
                />
              </label>
            </div>

            <h3 className="text-sm font-semibold text-[#173e32]">
              Warning signs and care-team review
            </h3>
            <label className="flex items-start gap-2 rounded-lg border border-[#E4E4DF] px-3 py-3 text-xs leading-relaxed text-[#141715]">
              <input
                type="checkbox"
                checked={woundRedness}
                onChange={(event) => setWoundRedness(event.target.checked)}
                className="mt-0.5 accent-[#11382F]"
              />
              Expanding redness around the wound
            </label>
            <label className="flex items-start gap-2 rounded-lg border border-[#E4E4DF] px-3 py-3 text-xs leading-relaxed text-[#141715]">
              <input
                type="checkbox"
                checked={shortnessOfBreath}
                onChange={(event) =>
                  setShortnessOfBreath(event.target.checked)
                }
                className="mt-0.5 accent-[#B91C1C]"
              />
              Shortness of breath
            </label>
            <label className="flex items-start gap-2 rounded-lg border border-[#E4E4DF] bg-[#FFFBEB] px-3 py-3 text-xs leading-relaxed text-[#141715]">
              <input
                type="checkbox"
                checked={requestAttention}
                onChange={(event) => setRequestAttention(event.target.checked)}
                className="mt-0.5 accent-[#B45309]"
              />
              Please flag this check-in for my treating team to review
            </label>

            <label className="flex items-start gap-3 rounded-lg border border-dashed border-[#cbd4cb] px-4 py-4 text-xs text-[#525855]">
              <ImagePlus className="mt-0.5 h-4 w-4 shrink-0 text-[#173e32]" />
              <span className="min-w-0 flex-1">
                <strong className="block text-[#141715]">Recovery photo · optional</strong>
                <span className="mt-1 block">JPEG, PNG, or WebP · maximum 5 MB</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    selectPhoto(event.currentTarget.files?.[0])
                  }
                  className="mt-2 block max-w-full text-[10px]"
                />
                {photo && <span className="mt-1 block">{photo.name}</span>}
                {photoError && (
                  <span className="mt-1 block text-[#B91C1C]" role="alert">
                    {photoError}
                  </span>
                )}
              </span>
            </label>

            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#11382F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0D2B24] disabled:opacity-50"
            >
              {busy ? "Saving check-in…" : "Save recovery check-in"}
            </button>
          </form>

          {latestEvaluation && (
            <div
              className={`rounded-xl border p-5 ${
                latestEvaluation.highest_severity === "CRITICAL"
                  ? "border-[#B91C1C] bg-[#FEF2F2]"
                  : latestEvaluation.triggered_flags.length > 0
                    ? "border-[#B45309] bg-[#FFFBEB]"
                    : "border-[#E4E4DF] bg-[#EDF4F1]"
              }`}
            >
              <p className="text-sm font-semibold">
                {latestEvaluation.highest_severity === "NONE"
                  ? "No automatic alert"
                  : `${latestEvaluation.highest_severity.toLowerCase()} alert`}
              </p>
              {latestEvaluation.triggered_flags.length === 0 ? (
                <p className="mt-2 text-sm text-[#141715]">
                  No automatic attention flag was triggered. This does not rule
                  out a concern; contact your care team if you are worried.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {latestEvaluation.triggered_flags.map((flag) => (
                    <div key={flag.code}>
                      <p className="text-sm font-semibold text-[#141715]">
                        {flag.title}
                      </p>
                      <p className="mt-1 text-xs text-[#525855]">
                        {flag.patient_instruction}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <section className="rounded-xl border border-[#E4E4DF] bg-white p-6">
            <div className="flex items-start gap-3">
              <CalendarDays className="mt-0.5 h-4 w-4 text-[#173e32]" />
              <div>
                <h2 className="text-base font-semibold text-[#141715]">
                  Recovery reminders &amp; follow-ups
                </h2>
                <p className="mt-1 text-sm text-[#525855]">
                  Reminders appear here when you return to CareLoop. Push and
                  email reminders are not available.
                </p>
              </div>
            </div>
            {reminders.length === 0 ? (
              <p className="mt-4 text-sm text-[#667169]">
                No follow-up appointments or reminders recorded.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[#E4E4DF]">
                {reminders.map((item) => {
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                    >
                      <span>
                        <strong className="block text-[#141715]">{item.label}</strong>
                        {item.note && (
                          <span className="text-[#525855]">{item.note}</span>
                        )}
                      </span>
                      <span className="text-[#525855]">
                        {new Date(item.at).toLocaleString()}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {checkins.length > 0 && (
            <section className="rounded-xl border border-[#E4E4DF] bg-white p-6">
              <h2 className="text-base font-semibold text-[#141715]">
                Recovery history · {checkins.length} check-in
                {checkins.length === 1 ? "" : "s"}
              </h2>
              <div className="mt-3 divide-y divide-[#E4E4DF]">
                {checkins.map((checkin) => (
                  <article key={checkin.checkin_id} className="py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-mono text-xs font-semibold text-[#141715]">
                        Day {checkin.milestone_day}
                        {checkin.recovery_milestone
                          ? ` · ${checkin.recovery_milestone}`
                          : ""}
                      </h3>
                      <time
                        dateTime={checkin.submitted_at}
                        className="text-[10px] text-[#667169]"
                      >
                        {new Date(checkin.submitted_at).toLocaleString()}
                      </time>
                    </div>
                    <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
                      <div><dt className="text-[#667169]">Temperature</dt><dd className="text-[#141715]">{checkin.temp_c.toFixed(1)}°C</dd></div>
                      <div><dt className="text-[#667169]">Pain</dt><dd className="text-[#141715]">{checkin.pain_score}/10 {checkin.discomfort_notes ? `· ${checkin.discomfort_notes}` : ""}</dd></div>
                      {checkin.heart_rate_bpm !== undefined && <div><dt className="text-[#667169]">Pulse</dt><dd className="text-[#141715]">{checkin.heart_rate_bpm} bpm</dd></div>}
                      {checkin.spo2_pct !== undefined && <div><dt className="text-[#667169]">Oxygen saturation</dt><dd className="text-[#141715]">{checkin.spo2_pct}%</dd></div>}
                      <div><dt className="text-[#667169]">Wound</dt><dd className="text-[#141715]">{formatOption(checkin.wound_status)}{checkin.wound_redness_expanding ? " · expanding redness" : ""}</dd></div>
                      <div><dt className="text-[#667169]">Mobility / activity</dt><dd className="text-[#141715]">{formatOption(checkin.mobility_status)}{checkin.activity_notes ? ` · ${checkin.activity_notes}` : ""}</dd></div>
                      <div><dt className="text-[#667169]">Medication</dt><dd className="text-[#141715]">{formatOption(checkin.medication_adherence)}{checkin.medication_side_effects ? ` · ${checkin.medication_side_effects}` : ""}</dd></div>
                      <div><dt className="text-[#667169]">Sleep / nutrition / well-being</dt><dd className="text-[#141715]">{formatOption(checkin.sleep_quality)} · {formatOption(checkin.nutrition_status)} · {formatOption(checkin.emotional_wellbeing)}</dd></div>
                      <div><dt className="text-[#667169]">Physiotherapy</dt><dd className="text-[#141715]">{formatOption(checkin.physiotherapy_status)}</dd></div>
                      <div><dt className="text-[#667169]">Concerning symptoms</dt><dd className="text-[#141715]">{checkin.unusual_symptoms || "None recorded"}{checkin.patient_requested_attention ? " · review requested" : ""}</dd></div>
                    </dl>
                    {checkin.wound_photo_id && (
                      <Image
                        src={`/api/care-loop?case_id=${encodeURIComponent(medicalCase.case_id)}&photo_id=${encodeURIComponent(checkin.wound_photo_id)}`}
                        alt={`Patient recovery photo: ${checkin.wound_photo_name ?? "uploaded image"}`}
                        width={720}
                        height={480}
                        unoptimized
                        className="mt-3 max-h-64 w-auto rounded-lg border border-[#E4E4DF] object-contain"
                      />
                    )}
                    {checkin.triggered_flags.length > 0 && (
                      <div className="mt-3 space-y-2 rounded-lg border border-[#efc5bc] bg-[#fff7f5] p-3 text-sm text-[#7d2c21]">
                        {checkin.triggered_flags.map((flag) => (
                          <div key={flag.code}>
                            <p className="font-semibold">{flag.title}</p>
                            <p className="mt-1">{flag.patient_instruction}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <div className="rounded-xl border border-[#E4E4DF] bg-white p-6">
            <h2 className="text-base font-semibold text-[#141715]">
              Local doctor handoff
            </h2>
            <p className="mt-1 text-sm text-[#525855]">
              Requires your permission to share the care record.
            </p>
            <button
              type="button"
              disabled={busy || Boolean(photoError)}
              onClick={async () =>
                setHandoff(await onGenerateHandoff(medicalCase.case_id))
              }
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-[#11382F] px-4 py-2.5 text-xs font-semibold text-[#11382F] disabled:opacity-50"
            >
              <FileJson className="h-4 w-4" />
              Create care summary
            </button>
            {handoff && (
              <div className="mt-4 space-y-3">
                <pre className="max-h-72 overflow-auto rounded-lg bg-[#FAF9F6] p-3 text-[10px] leading-relaxed text-[#525855]">
                  {handoff.summary_markdown}
                </pre>
                <button
                  type="button"
                  onClick={downloadJson}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#11382F] px-3.5 py-2 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download structured care record (FHIR R4)
                </button>
              </div>
            )}
          </div>
          <div className="rounded-xl border border-[#E4E4DF] bg-white p-6">
            <p className="text-xs font-semibold text-[#141715]">
              About attention alerts
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#525855]">
              Alerts use fixed rules and your reported symptoms, not an AI
              diagnosis. They may not identify every concern and do not replace
              care from your clinician.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
