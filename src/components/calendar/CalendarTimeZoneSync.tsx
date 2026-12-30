"use client";

// Only initialize new spaces from this device. Opening an existing space
// in another zone must never change the shared calendar preference.
export default function CalendarTimeZoneSync() {
  return <input type="hidden" name="timeZone" ref={input => {
    if (input) input.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }} />;
}
