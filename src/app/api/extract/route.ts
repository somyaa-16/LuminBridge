import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";
import {
  appendAuditEntry,
  getAuditIntegritySummary,
  getStore,
} from "@/lib/demo-store";
import { isGeminiConfigured } from "@/lib/supabase-admin";
import type { BoundingBox, PassportField, SourceDocument } from "@/lib/types";

interface ExtractedSchemaItem {
  field_key: string;
  label: string;
  category: string;
  value: string;
  unit_or_context: string;
  source_page: number;
  box_2d: number[];
}

function normalizeBox(raw: number[] | undefined, fallbackIndex: number): BoundingBox {
  if (Array.isArray(raw) && raw.length === 4 && raw.every((n) => Number.isFinite(n))) {
    return [
      Math.max(0, Math.min(1000, Math.round(raw[0]))),
      Math.max(0, Math.min(1000, Math.round(raw[1]))),
      Math.max(0, Math.min(1000, Math.round(raw[2]))),
      Math.max(0, Math.min(1000, Math.round(raw[3]))),
    ];
  }
  const top = 160 + fallbackIndex * 140;
  return [top, 95, Math.min(920, top + 90), 895];
}

function fallbackDeterministicExtraction(
  documentText: string
): ExtractedSchemaItem[] {
  const lines = documentText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: ExtractedSchemaItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.toLowerCase();
    if (lower.includes("hba1c") || lower.includes("a1c")) {
      items.push({
        field_key: "hba1c_extracted",
        label: "Glycated Hemoglobin (HbA1c)",
        category: "Lab Result",
        value: line,
        unit_or_context: "Extracted verbatim from uploaded record",
        source_page: 1,
        box_2d: [180 + i * 110, 95, 260 + i * 110, 895],
      });
    } else if (lower.includes("allergy") || lower.includes("penicillin")) {
      items.push({
        field_key: "allergy_extracted",
        label: "Documented Allergy",
        category: "Allergy",
        value: line,
        unit_or_context: "Extracted verbatim from uploaded record",
        source_page: 1,
        box_2d: [180 + i * 110, 95, 260 + i * 110, 895],
      });
    } else if (
      lower.includes("x-ray") ||
      lower.includes("xray") ||
      lower.includes("mri") ||
      lower.includes("radiograph") ||
      lower.includes("knee")
    ) {
      items.push({
        field_key: "imaging_finding_extracted",
        label: "Radiology Report Finding",
        category: "Imaging",
        value: line,
        unit_or_context: "Extracted verbatim from imaging report",
        source_page: 1,
        box_2d: [180 + i * 110, 95, 260 + i * 110, 895],
      });
    }
  }

  if (items.length === 0) {
    items.push({
      field_key: "clinical_note_fact",
      label: "Uploaded Clinical Record Fact",
      category: "Clinical Record",
      value: lines[0] ?? "Weight-Bearing Right Knee X-Ray: Joint space narrowing < 1 mm",
      unit_or_context: "Demo extraction fallback (verbatim)",
      source_page: 1,
      box_2d: [220, 95, 310, 895],
    });
  }

  return items;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      case_id?: string;
      document_title?: string;
      doc_type?: string;
      document_text?: string;
    };

    const caseId = body.case_id ?? "CASE-2026-TKA-084";
    const documentTitle =
      body.document_title?.trim() || "Uploaded Pre-Op Clinical Record";
    const docType = body.doc_type?.trim() || "CLINICAL_RECORD";
    const documentText =
      body.document_text?.trim() ||
      "Standing AP & Lateral Knee Radiograph: Medial compartment joint-space loss (<1 mm), tricompartmental osteophytes. Resting BP 126/76 mmHg.";

    const store = getStore();
    const medicalCase = store.cases.find((c) => c.case_id === caseId);
    if (!medicalCase) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }

    let extractedItems: ExtractedSchemaItem[] = [];
    let engineUsed: "GEMINI_2_5_FLASH" | "DEMO_DETERMINISTIC_FALLBACK" =
      "DEMO_DETERMINISTIC_FALLBACK";

    if (isGeminiConfigured()) {
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Extract structured clinical facts verbatim from this patient-uploaded document.\n\nDocument Title: ${documentTitle}\nDocument Text:\n${documentText}`,
                },
              ],
            },
          ],
          config: {
            systemInstruction:
              "You are a strict clinical record field extractor. NEVER diagnose, triage, predict clinical risk, recommend treatments, or prescribe medications. Only extract verbatim structured fields with source_page and normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 scale.",
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                fields: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      field_key: { type: Type.STRING },
                      label: { type: Type.STRING },
                      category: { type: Type.STRING },
                      value: { type: Type.STRING },
                      unit_or_context: { type: Type.STRING },
                      source_page: { type: Type.INTEGER },
                      box_2d: {
                        type: Type.ARRAY,
                        items: { type: Type.INTEGER },
                      },
                    },
                    required: [
                      "field_key",
                      "label",
                      "category",
                      "value",
                      "unit_or_context",
                      "source_page",
                      "box_2d",
                    ],
                  },
                },
              },
              required: ["fields"],
            },
          },
        });

        const parsed = JSON.parse(response.text ?? "{}") as {
          fields?: ExtractedSchemaItem[];
        };
        if (Array.isArray(parsed.fields) && parsed.fields.length > 0) {
          extractedItems = parsed.fields;
          engineUsed = "GEMINI_2_5_FLASH";
        }
      } catch (geminiError) {
        console.warn(
          "Gemini extraction fallback triggered:",
          geminiError instanceof Error ? geminiError.message : geminiError
        );
      }
    }

    if (extractedItems.length === 0) {
      extractedItems = fallbackDeterministicExtraction(documentText);
    }

    const docId = `DOC-UPL-${Date.now().toString().slice(-5)}`;
    const newFields: PassportField[] = extractedItems.map((item, idx) => {
      const box = normalizeBox(item.box_2d, idx);
      return {
        field_id: `FLD-EXT-${Date.now().toString().slice(-4)}-${idx + 1}`,
        case_id: caseId,
        field_key: item.field_key,
        label: item.label,
        category: item.category,
        extracted_value: {
          value: item.value,
          source_context: item.unit_or_context,
        },
        source_document_id: docId,
        source_page: Math.max(1, item.source_page || 1),
        bounding_box: box,
        verification_status: "UNVERIFIED",
        verified_at: null,
      };
    });

    const newDocument: SourceDocument = {
      document_id: docId,
      case_id: caseId,
      storage_uri: `vault://cases/${caseId}/${docId.toLowerCase()}.pdf`,
      file_hash_sha256: "9b74c9897bac770ffc029102a200c5de" + Date.now().toString(16),
      doc_type: docType,
      title: documentTitle,
      page_count: 1,
      uploaded_at: new Date().toISOString(),
      pages: [
        {
          page: 1,
          header: `${documentTitle.toUpperCase()} (PAGE 1 OF 1)`,
          lines: newFields.map((field) => ({
            text: `${field.label}: ${field.extracted_value.value}`,
            box_2d: field.bounding_box,
            highlight_key: field.field_id,
          })),
        },
      ],
    };

    store.documents.push(newDocument);
    store.fields.push(...newFields);

    appendAuditEntry({
      grant_id: null,
      case_id: caseId,
      actor_id: "system-field-extractor",
      actor_role: engineUsed,
      action: "EXTRACT_UNVERIFIED_PASSPORT_FIELDS",
      resource_id: docId,
    });

    return NextResponse.json({
      engine: engineUsed,
      safety_invariant:
        "AI strictly restricted to structured field extraction. All extracted fields are UNVERIFIED until patient review.",
      document: newDocument,
      extracted_fields: newFields,
      documents: store.documents,
      fields: store.fields,
      auditLog: store.auditLog,
      auditIntegrity: getAuditIntegritySummary(),
    });
  } catch (error) {
    console.error("API /api/extract error:", error);
    return NextResponse.json(
      { error: "Failed to extract structured clinical fields" },
      { status: 500 }
    );
  }
}
