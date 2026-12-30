import { planInstant } from "./space-time";
import { parseJsonStringArray } from "@/lib/parsers";
import { normalizeTags } from "@/lib/tags";

export type ParsedPlaceFields = {
  placeId: string | null;
  placeName: string | null;
  placeAddress: string | null;
  placeLat: number | null;
  placeLng: number | null;
  placeUrl: string | null;
  placeWebsite: string | null;
  placeOpeningHours: string[] | null;
  placePhotoUrls: string[] | null;
};

export type ParsedEventFormData = ParsedPlaceFields & {
  title: string;
  description: string | null;
  dateTimeStart: Date;
  dateTimeEnd: Date | null;
  timeIsSet: boolean;
  tags: string[];
  addToGoogleCalendar: boolean;
};

function optionalString(formData: FormData, key: string) {
  return formData.get(key)?.toString() || null;
}

function optionalTrimmedString(formData: FormData, key: string) {
  return formData.get(key)?.toString().trim() || null;
}

function optionalFloat(formData: FormData, key: string) {
  const value = Number.parseFloat(formData.get(key)?.toString() ?? "");
  return Number.isNaN(value) ? null : value;
}

export function parsePlaceFields(formData: FormData): ParsedPlaceFields {
  return {
    placeId: optionalString(formData, "placeId"),
    placeName: optionalString(formData, "placeName"),
    placeAddress: optionalString(formData, "placeAddress"),
    placeWebsite: optionalString(formData, "placeWebsite"),
    placeOpeningHours: parseJsonStringArray(
      formData.get("placeOpeningHours")?.toString() ?? null,
    ),
    placePhotoUrls: parseJsonStringArray(
      formData.get("placePhotoUrls")?.toString() ?? null,
    ),
    placeLat: optionalFloat(formData, "placeLat"),
    placeLng: optionalFloat(formData, "placeLng"),
    placeUrl: optionalString(formData, "placeUrl"),
  };
}

export function parseEventFormData(formData: FormData, zone: string,
  original?: { dateTimeStart: Date; dateTimeEnd: Date | null }): ParsedEventFormData {
  const title = optionalTrimmedString(formData, "title") ?? "";
  const description = optionalTrimmedString(formData, "description");
  const date = formData.get("date")?.toString();
  const endDate = optionalTrimmedString(formData, "endDate") ?? "";
  const rawTime = formData.get("time")?.toString() || "";
  const timeIsSet = rawTime.length > 0;
  const time = timeIsSet ? rawTime : "12:00";
  const rawTimeEnd = formData.get("timeEnd")?.toString() || "";

  if (!title || !date) {
    throw new Error("Title and date are required.");
  }

  const dateTimeStart = planInstant(date, time, zone, original?.dateTimeStart);
  const dateTimeEnd = rawTimeEnd || (endDate && endDate !== date)
    ? planInstant(endDate || date, rawTimeEnd || time, zone, original?.dateTimeEnd)
    : null;

  if (dateTimeEnd && dateTimeEnd < dateTimeStart) {
    throw new Error("End date cannot be before the start date.");
  }

  return {
    title,
    description,
    dateTimeStart,
    dateTimeEnd,
    timeIsSet,
    tags: normalizeTags(formData.get("tags")),
    addToGoogleCalendar: formData.get("addToGoogleCalendar") === "true",
    ...parsePlaceFields(formData),
  };
}
