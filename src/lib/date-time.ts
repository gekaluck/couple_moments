import { dateKeyInTimeZone } from "./calendar";

export function formatTimeInputValue(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}

export function isPastWallTime(date: string, time: string, timeZone: string, now = new Date()) {
  if (!date) return false;
  const today = dateKeyInTimeZone(now, timeZone);
  return date < today || (date === today && !!time && time < formatTimeInputValue(now, timeZone));
}
