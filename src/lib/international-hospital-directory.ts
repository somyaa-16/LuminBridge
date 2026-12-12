export type ProcedureArea =
  | "orthopaedics"
  | "cardiac"
  | "spine"
  | "transplant"
  | "ophthalmology";

export type OriginCountryId = "US" | "GB" | "CA" | "AU" | "AE";

export interface OriginCountry {
  id: OriginCountryId;
  name: string;
  currency: "USD" | "GBP" | "CAD" | "AUD" | "AED";
  locale: string;
  cities: string[];
  aliases: string[];
}

export interface InternationalHospital {
  id: string;
  countryId: OriginCountryId;
  city: string;
  name: string;
  procedureAreas: ProcedureArea[];
  officialUrl: string;
  contactUrl: string;
}

export const ORIGIN_COUNTRIES: OriginCountry[] = [
  {
    id: "US",
    name: "United States",
    currency: "USD",
    locale: "en-US",
    cities: ["Baltimore", "Boston", "Cleveland", "New York", "Rochester"],
    aliases: ["united states", "united states of america", "usa", "us"],
  },
  {
    id: "GB",
    name: "United Kingdom",
    currency: "GBP",
    locale: "en-GB",
    cities: ["Birmingham", "Cambridge", "London", "Manchester"],
    aliases: ["united kingdom", "uk", "great britain", "england"],
  },
  {
    id: "CA",
    name: "Canada",
    currency: "CAD",
    locale: "en-CA",
    cities: ["Montreal", "Ottawa", "Toronto", "Vancouver"],
    aliases: ["canada"],
  },
  {
    id: "AU",
    name: "Australia",
    currency: "AUD",
    locale: "en-AU",
    cities: ["Brisbane", "Melbourne", "Perth", "Sydney"],
    aliases: ["australia"],
  },
  {
    id: "AE",
    name: "United Arab Emirates",
    currency: "AED",
    locale: "en-AE",
    cities: ["Abu Dhabi", "Dubai", "Sharjah"],
    aliases: ["united arab emirates", "uae", "emirates"],
  },
];

const ALL_AREAS: ProcedureArea[] = [
  "orthopaedics",
  "cardiac",
  "spine",
  "transplant",
  "ophthalmology",
];

export const INTERNATIONAL_HOSPITALS: InternationalHospital[] = [
  {
    id: "mayo-rochester",
    countryId: "US",
    city: "Rochester",
    name: "Mayo Clinic",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.mayoclinic.org/",
    contactUrl: "https://www.mayoclinic.org/patient-visitor-guide/international",
  },
  {
    id: "cleveland-clinic-ohio",
    countryId: "US",
    city: "Cleveland",
    name: "Cleveland Clinic",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://my.clevelandclinic.org/",
    contactUrl: "https://my.clevelandclinic.org/patients/international",
  },
  {
    id: "hss-new-york",
    countryId: "US",
    city: "New York",
    name: "Hospital for Special Surgery",
    procedureAreas: ["orthopaedics", "spine"],
    officialUrl: "https://www.hss.edu/",
    contactUrl: "https://www.hss.edu/",
  },
  {
    id: "johns-hopkins-baltimore",
    countryId: "US",
    city: "Baltimore",
    name: "Johns Hopkins Hospital",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.hopkinsmedicine.org/",
    contactUrl: "https://www.hopkinsmedicine.org/international",
  },
  {
    id: "mass-general-boston",
    countryId: "US",
    city: "Boston",
    name: "Massachusetts General Hospital",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.massgeneral.org/",
    contactUrl: "https://www.massgeneral.org/international",
  },
  {
    id: "rnoh-london",
    countryId: "GB",
    city: "London",
    name: "Royal National Orthopaedic Hospital",
    procedureAreas: ["orthopaedics", "spine"],
    officialUrl: "https://www.rnoh.nhs.uk/",
    contactUrl: "https://www.rnoh.nhs.uk/",
  },
  {
    id: "london-clinic",
    countryId: "GB",
    city: "London",
    name: "The London Clinic",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://www.thelondonclinic.co.uk/",
    contactUrl: "https://www.thelondonclinic.co.uk/international-patients",
  },
  {
    id: "kings-college-london",
    countryId: "GB",
    city: "London",
    name: "King's College Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://www.kch.nhs.uk/",
    contactUrl: "https://www.kch.nhs.uk/",
  },
  {
    id: "royal-papworth-cambridge",
    countryId: "GB",
    city: "Cambridge",
    name: "Royal Papworth Hospital",
    procedureAreas: ["cardiac", "transplant"],
    officialUrl: "https://royalpapworth.nhs.uk/",
    contactUrl: "https://royalpapworth.nhs.uk/",
  },
  {
    id: "queen-elizabeth-birmingham",
    countryId: "GB",
    city: "Birmingham",
    name: "Queen Elizabeth Hospital Birmingham",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://www.uhb.nhs.uk/",
    contactUrl: "https://www.uhb.nhs.uk/",
  },
  {
    id: "manchester-royal-infirmary",
    countryId: "GB",
    city: "Manchester",
    name: "Manchester Royal Infirmary",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://mft.nhs.uk/mri/",
    contactUrl: "https://mft.nhs.uk/mri/",
  },
  {
    id: "uhn-toronto",
    countryId: "CA",
    city: "Toronto",
    name: "University Health Network",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.uhn.ca/",
    contactUrl: "https://www.uhn.ca/",
  },
  {
    id: "sunnybrook-toronto",
    countryId: "CA",
    city: "Toronto",
    name: "Sunnybrook Health Sciences Centre",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant"],
    officialUrl: "https://sunnybrook.ca/",
    contactUrl: "https://sunnybrook.ca/",
  },
  {
    id: "vancouver-general",
    countryId: "CA",
    city: "Vancouver",
    name: "Vancouver General Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://www.vch.ca/en/location/vancouver-general-hospital",
    contactUrl: "https://www.vch.ca/en/location/vancouver-general-hospital",
  },
  {
    id: "muhc-montreal",
    countryId: "CA",
    city: "Montreal",
    name: "McGill University Health Centre",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://muhc.ca/",
    contactUrl: "https://muhc.ca/",
  },
  {
    id: "ottawa-hospital",
    countryId: "CA",
    city: "Ottawa",
    name: "The Ottawa Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant"],
    officialUrl: "https://www.ottawahospital.on.ca/",
    contactUrl: "https://www.ottawahospital.on.ca/",
  },
  {
    id: "rpa-sydney",
    countryId: "AU",
    city: "Sydney",
    name: "Royal Prince Alfred Hospital",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.slhd.nsw.gov.au/rpa/",
    contactUrl: "https://www.slhd.nsw.gov.au/rpa/",
  },
  {
    id: "st-vincents-sydney",
    countryId: "AU",
    city: "Sydney",
    name: "St Vincent's Hospital Sydney",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant"],
    officialUrl: "https://www.svhs.org.au/",
    contactUrl: "https://www.svhs.org.au/",
  },
  {
    id: "alfred-melbourne",
    countryId: "AU",
    city: "Melbourne",
    name: "The Alfred",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant"],
    officialUrl: "https://www.alfredhealth.org.au/",
    contactUrl: "https://www.alfredhealth.org.au/",
  },
  {
    id: "royal-melbourne",
    countryId: "AU",
    city: "Melbourne",
    name: "Royal Melbourne Hospital",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.thermh.org.au/",
    contactUrl: "https://www.thermh.org.au/",
  },
  {
    id: "princess-alexandra-brisbane",
    countryId: "AU",
    city: "Brisbane",
    name: "Princess Alexandra Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://metrosouth.health.qld.gov.au/princess-alexandra-hospital",
    contactUrl: "https://metrosouth.health.qld.gov.au/princess-alexandra-hospital",
  },
  {
    id: "royal-perth-hospital",
    countryId: "AU",
    city: "Perth",
    name: "Royal Perth Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "transplant", "ophthalmology"],
    officialUrl: "https://rph.health.wa.gov.au/",
    contactUrl: "https://rph.health.wa.gov.au/",
  },
  {
    id: "cleveland-clinic-abu-dhabi",
    countryId: "AE",
    city: "Abu Dhabi",
    name: "Cleveland Clinic Abu Dhabi",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://www.clevelandclinicabudhabi.ae/en",
    contactUrl: "https://www.clevelandclinicabudhabi.ae/en/patients-and-visitors/international-patients",
  },
  {
    id: "burjeel-medical-city",
    countryId: "AE",
    city: "Abu Dhabi",
    name: "Burjeel Medical City",
    procedureAreas: ALL_AREAS,
    officialUrl: "https://www.burjeelmedicalcity.com/",
    contactUrl: "https://www.burjeelmedicalcity.com/",
  },
  {
    id: "american-hospital-dubai",
    countryId: "AE",
    city: "Dubai",
    name: "American Hospital Dubai",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://www.ahdubai.com/",
    contactUrl: "https://www.ahdubai.com/",
  },
  {
    id: "mediclinic-city-dubai",
    countryId: "AE",
    city: "Dubai",
    name: "Mediclinic City Hospital",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://www.mediclinic.ae/en/dubai/",
    contactUrl: "https://www.mediclinic.ae/en/dubai/",
  },
  {
    id: "kings-college-dubai",
    countryId: "AE",
    city: "Dubai",
    name: "King's College Hospital London – Dubai",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://kingscollegehospitaldubai.com/",
    contactUrl: "https://kingscollegehospitaldubai.com/",
  },
  {
    id: "university-hospital-sharjah",
    countryId: "AE",
    city: "Sharjah",
    name: "University Hospital Sharjah",
    procedureAreas: ["orthopaedics", "cardiac", "spine", "ophthalmology"],
    officialUrl: "https://www.uhs.ae/",
    contactUrl: "https://www.uhs.ae/",
  },
];

export function getProcedureArea(procedure: string): ProcedureArea | null {
  const normalized = procedure.toLocaleLowerCase();
  if (normalized.includes("knee") || normalized.includes("hip")) {
    return "orthopaedics";
  }
  if (normalized.includes("bypass") || normalized.includes("cabg")) {
    return "cardiac";
  }
  if (normalized.includes("spinal") || normalized.includes("microdiscectomy")) {
    return "spine";
  }
  if (normalized.includes("liver") || normalized.includes("transplant")) {
    return "transplant";
  }
  if (normalized.includes("cataract") || normalized.includes("eye")) {
    return "ophthalmology";
  }
  return null;
}

export function getOriginCountryId(homeCountry: string): OriginCountryId {
  const normalized = homeCountry.trim().toLocaleLowerCase();
  return (
    ORIGIN_COUNTRIES.find((country) =>
      country.aliases.some(
        (alias) => new RegExp(`(^|[^a-z])${alias}([^a-z]|$)`).test(normalized)
      )
    )?.id ?? "US"
  );
}
