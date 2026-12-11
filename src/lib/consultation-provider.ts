import { timingSafeEqual } from "node:crypto";
import { HOSPITAL_DIRECTORY } from "./hospital-directory";

export function getConsultationProviderHospitalId(): string | null {
  const hospitalId = process.env.HOSPITAL_CONSULTATION_API_HOSPITAL_ID;
  return hospitalId &&
    HOSPITAL_DIRECTORY.some((hospital) => hospital.id === hospitalId)
    ? hospitalId
    : null;
}

export function isConsultationProviderConfiguredFor(hospitalId: string): boolean {
  return (
    getConsultationProviderHospitalId() === hospitalId &&
    Boolean(process.env.HOSPITAL_CONSULTATION_API_TOKEN)
  );
}

export function hasConsultationProviderToken(request: Request): boolean {
  const expectedToken = process.env.HOSPITAL_CONSULTATION_API_TOKEN;
  const authorization = request.headers.get("authorization");
  if (!expectedToken || !authorization?.startsWith("Bearer ")) return false;

  const provided = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return (
    provided.length === expected.length &&
    timingSafeEqual(provided, expected)
  );
}
