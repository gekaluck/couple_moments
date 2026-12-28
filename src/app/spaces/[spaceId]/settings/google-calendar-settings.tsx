'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, RefreshCw } from 'lucide-react';
import SettingsDisclosure from './settings-disclosure';
import ConfirmDialog from '@/components/ConfirmDialog';
import LocalTime from '@/components/time/LocalTime';

type Calendar = {
  id: string;
  calendarId: string;
  summary: string;
  primary: boolean;
  selected: boolean;
  backgroundColor?: string;
  foregroundColor?: string;
};

type SyncState = {
  lastSyncedAt: string | null;
  lastSyncError: string | null;
};

type GoogleCalendarData = {
  account: {
    id: string;
    email: string;
    isRevoked: boolean;
  };
  calendars: Calendar[];
  syncState: SyncState | null;
} | null;

type GoogleCalendarSettingsProps = {
  demo: boolean;
  partnerName?: string;
};

const GOOGLE_CALENDAR_REQUEST_TIMEOUT_MS = 12_000;

async function fetchGoogleCalendarSettings() {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    GOOGLE_CALENDAR_REQUEST_TIMEOUT_MS,
  );

  try {
    return await fetch('/api/integrations/google/calendars', {
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getResponseError(response: Response, fallback: string) {
  try {
    const payload: unknown = await response.json();
    if (
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
    ) {
      return payload.error;
    }
  } catch {
    // Use the user-facing fallback when the server did not return JSON.
  }

  return fallback;
}

export default function GoogleCalendarSettings({ demo, partnerName }: GoogleCalendarSettingsProps) {
  const router = useRouter();
  const [data, setData] = useState<GoogleCalendarData>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<{ calendarId: string; selected: boolean } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDisconnectOpen, setIsDisconnectOpen] = useState(false);

  const isSelected = (calendar: Calendar) =>
    updating?.calendarId === calendar.calendarId ? updating.selected : calendar.selected;
  const selectedCalendarsCount = data?.calendars.filter(isSelected).length ?? 0;

  useEffect(() => {
    if (!demo) void loadData();
  }, [demo]);

  async function loadData() {
    setLoading(true);
    setError(null);

    try {
      const res = await fetchGoogleCalendarSettings();
      if (res.status === 404) {
        // Not connected
        setData(null);
      } else if (res.ok) {
        const json = await res.json();
        setData(json);
      } else {
        setError(
          await getResponseError(
            res,
            'Failed to load Google Calendar settings',
          ),
        );
      }
    } catch (error) {
      setError(
        error instanceof Error && error.name === 'AbortError'
          ? 'Google Calendar settings took too long to load. Please try again.'
          : 'Failed to load Google Calendar settings',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnect() {
    try {
      const res = await fetch('/api/integrations/google/disconnect', {
        method: 'DELETE',
      });

      if (res.ok) {
        setData(null);
        setError(null);
        setIsDisconnectOpen(false);
        router.refresh();
      } else {
        const json = await res.json();
        throw new Error(json.error || 'Failed to disconnect');
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to disconnect Google Calendar';
      setError(message);
      throw error;
    }
  }

  async function handleToggleCalendar(calendarId: string, selected: boolean) {
    setUpdating({ calendarId, selected });
    setError(null);
    try {
      const res = await fetch('/api/integrations/google/calendars/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calendarId, selected }),
      });

      if (res.ok) {
        await loadData();
      } else {
        const json = await res.json();
        setError(json.error || 'Failed to toggle calendar');
      }
    } catch {
      setError('Failed to toggle calendar');
    } finally {
      setUpdating(null);
    }
  }

  async function handleSync() {
    setSyncing(true);
    setError(null);

    try {
      const res = await fetch('/api/integrations/google/sync', {
        method: 'POST',
      });

      if (res.ok) {
        await loadData();
      } else {
        const json = await res.json();
        setError(json.error || 'Failed to sync');
      }
    } catch {
      setError('Failed to sync availability');
    } finally {
      setSyncing(false);
    }
  }

  const start = "/api/integrations/google/start";
  const action = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#faeae8] px-3.5 text-[13px] font-bold text-[#ac2c42] hover:bg-[#f9deda] disabled:opacity-60";
  const explanation = partnerName
    ? `Show ${partnerName} when you’re busy without sharing event titles.`
    : "Choose which calendars show busy times in Duet.";

  if (demo || !data) {
    return (
      <div className="flex items-start gap-2.5 px-3.5 pb-3.5 pt-2.5">
        <CalendarDays size={19} className="mt-3 shrink-0 text-[#826a60]" />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-1">
            <h3 className="text-sm font-semibold">Google Calendar</h3>
            {demo ? (
              <span className="text-[13px] font-medium text-[#755e54]">Off in demo</span>
            ) : loading ? (
              <span className="text-[13px] text-[#755e54]" role="status">Checking…</span>
            ) : error ? (
              <button className={action} onClick={loadData}>Retry</button>
            ) : (
              <a className={action} href={start} aria-label="Connect Google Calendar">Connect</a>
            )}
          </div>
          <p className="mt-1.5 text-pretty text-[13px] leading-snug text-[#776257] [overflow-wrap:anywhere]">
            {demo ? "Connect in your own space to share busy times." : error || explanation}
          </p>
        </div>
      </div>
    );
  }

  const busy = syncing || !!updating || loading;
  const revoked = data.account.isRevoked;
  const sync = data.syncState;
  const status = revoked ? "Reconnect" : sync?.lastSyncError || error ? "Sync issue" : "Connected";

  return (
    <SettingsDisclosure
      icon={<CalendarDays size={19} />}
      label="Google Calendar"
      previewValue={<span className={status === "Connected" ? "text-[#196b60]" : "text-[#ac2c42]"}>{status}</span>}
      description={
        revoked ? "Allow access again to resume syncing." :
        !selectedCalendarsCount ? "Choose calendars to share busy times." :
        `${selectedCalendarsCount} calendar${selectedCalendarsCount === 1 ? "" : "s"} selected`
      }
    >
      <div className="grid gap-3 rounded-xl bg-[#fffcf8] p-3">
        <p className="font-medium">{data.account.email}</p>
        <p className="text-[13px] text-[#776257]">
          {sync?.lastSyncedAt ? (
            <>Last synced <LocalTime value={sync.lastSyncedAt} options={{
              month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
            }} /></>
          ) : "No successful sync yet"}
        </p>
        {(error || sync?.lastSyncError) && (
          <p role="alert" className="text-[13px] text-[#ac2c42]">{error || sync?.lastSyncError}</p>
        )}
        {error && <button className={action} disabled={busy} onClick={loadData}>Reload settings</button>}
        {revoked ? (
          <a href={start} className={action}>Reconnect Google Calendar</a>
        ) : (
          <>
            {data.calendars.length > 0 && (
              <fieldset disabled={busy}>
                <legend className="text-[13px] text-[#776257]">{explanation}</legend>
                {data.calendars.map((calendar) => (
                  <label key={calendar.id} className="flex min-h-11 cursor-pointer items-center gap-2 py-1">
                    <input type="checkbox" checked={isSelected(calendar)}
                      onChange={(e) => handleToggleCalendar(calendar.calendarId, e.target.checked)}
                      className="size-4 shrink-0 accent-[#b13349]" />
                    <span className="min-w-0 flex-1">{calendar.summary}</span>
                    {calendar.primary && <span className="text-xs text-[#776257]">Primary</span>}
                    {calendar.backgroundColor && <span className="size-3 rounded-full" style={{ backgroundColor: calendar.backgroundColor }} />}
                  </label>
                ))}
              </fieldset>
            )}
            <button className={action} disabled={busy} onClick={handleSync}>
              <RefreshCw size={16} className={syncing ? "animate-spin" : ""} />
              {syncing ? "Syncing…" : "Sync now"}
            </button>
          </>
        )}
        <button onClick={() => setIsDisconnectOpen(true)} disabled={busy} className="min-h-11 font-medium text-[#ac2c42]">
          Disconnect Google Calendar
        </button>
      </div>
      <ConfirmDialog
        isOpen={isDisconnectOpen}
        onClose={() => setIsDisconnectOpen(false)}
        onConfirm={handleDisconnect}
        title="Disconnect Google Calendar?"
        message="Duet will stop syncing availability from your Google calendars until you reconnect."
        confirmLabel="Disconnect"
        variant="danger"
      />
    </SettingsDisclosure>
  );
}
