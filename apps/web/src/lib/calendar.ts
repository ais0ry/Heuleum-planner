/**
 * Client-side calendar sync. Tokens never leave the device (OS keychain on desktop,
 * a non-extractable-key encrypted store on web), so E2E encryption is preserved:
 * the sync server never sees calendar data in the clear.
 *
 *  - Google Calendar: OAuth 2.0 + PKCE. Desktop uses a loopback redirect (Rust listener);
 *    web uses the same flow with a redirect back to /oauth/google.
 *  - iCloud: CalDAV with an app-specific password (desktop: Tauri HTTP plugin, no CORS).
 */
import { baseFields, type CalendarAccount, type CalendarEvent, type Task } from '@heuleum/core';
import { addDays, startOfDay } from 'date-fns';
import { getServices } from '../state/services';
import { useApp } from '../state/store';
import { isTauri, platform, secrets } from '../platform';
import { buildIcsEvent, parseIcs } from './ics';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/tasks.readonly',
].join(' ');
export const googleConfigured = Boolean(GOOGLE_CLIENT_ID);

// ---------- HTTP (Tauri plugin bypasses CORS for CalDAV) ----------
async function http(url: string, init: RequestInit): Promise<Response> {
  if (isTauri) {
    const { fetch: tfetch } = await import('@tauri-apps/plugin-http');
    return tfetch(url, init);
  }
  return fetch(url, init);
}

// ---------- PKCE helpers ----------
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  return { verifier, challenge };
}

interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
}

async function exchange(body: Record<string, string>): Promise<GoogleTokens> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID!, ...body }),
  });
  if (!res.ok) throw new Error(`Google token error ${res.status}`);
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    expires_at: Date.now() + json.expires_in * 1000 - 60_000,
  };
}

/** Start Google sign-in. On desktop resolves when done; on web redirects and finishes in `completeGoogleRedirect`. */
export async function connectGoogle(): Promise<CalendarAccount | null> {
  if (!GOOGLE_CLIENT_ID) throw new Error('GOOGLE_NOT_CONFIGURED');
  const { verifier, challenge } = await pkce();
  const params = (redirect: string) =>
    new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: redirect,
      response_type: 'code',
      scope: GOOGLE_SCOPES,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
    });

  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    const port = await invoke<number>('oauth_loopback_start');
    const redirect = `http://127.0.0.1:${port}`;
    await platform.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params(redirect)}`);
    const code = await invoke<string>('oauth_loopback_wait');
    const tokens = await exchange({
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirect,
    });
    return saveGoogleAccount(tokens);
  }
  const redirect = `${location.origin}/?oauth=google`;
  sessionStorage.setItem('heuleum.pkce', verifier);
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params(redirect)}`);
  return null;
}

export async function completeGoogleRedirect(): Promise<boolean> {
  const url = new URL(location.href);
  if (url.searchParams.get('oauth') !== 'google') return false;
  const code = url.searchParams.get('code');
  const verifier = sessionStorage.getItem('heuleum.pkce');
  history.replaceState(null, '', '/');
  if (!code || !verifier) return false;
  const tokens = await exchange({
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: `${location.origin}/?oauth=google`,
  });
  sessionStorage.removeItem('heuleum.pkce');
  await saveGoogleAccount(tokens);
  return true;
}

async function saveGoogleAccount(tokens: GoogleTokens) {
  const { repo } = getServices();
  const existing = useApp.getState().calendarAccounts?.find((a) => a.provider === 'google');
  const account: CalendarAccount = existing ?? {
    ...baseFields(),
    provider: 'google',
    label: 'Google',
    credentialRef: '',
    writeCalendarId: null,
  };
  account.credentialRef = `google:${account.id}`;
  await secrets.set(account.credentialRef, JSON.stringify(tokens));
  await repo.put('calendarAccount', account);
  await useApp.getState().reload('calendarAccount');
  return account;
}

async function googleToken(account: CalendarAccount): Promise<string> {
  const raw = await secrets.get(account.credentialRef);
  if (!raw) throw new Error('NOT_CONNECTED');
  let tokens = JSON.parse(raw) as GoogleTokens;
  if (Date.now() > tokens.expires_at && tokens.refresh_token) {
    const fresh = await exchange({
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    });
    tokens = { ...fresh, refresh_token: fresh.refresh_token ?? tokens.refresh_token };
    await secrets.set(account.credentialRef, JSON.stringify(tokens));
  }
  return tokens.access_token;
}

export async function googleApi<T>(
  account: CalendarAccount,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await googleToken(account);
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Google API ${res.status}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

interface GEvent {
  id: string;
  summary?: string;
  status?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}

async function syncGoogle(
  account: CalendarAccount,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const list = await googleApi<{
    items: { id: string; selected?: boolean; summary: string; accessRole: string }[];
  }>(account, '/calendar/v3/users/me/calendarList');
  const out: CalendarEvent[] = [];
  for (const cal of list.items.filter((c) => c.selected !== false)) {
    const q = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '500',
    });
    const res = await googleApi<{ items: GEvent[] }>(
      account,
      `/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`,
    );
    for (const e of res.items) {
      if (e.status === 'cancelled') continue;
      const allDay = !e.start.dateTime;
      out.push({
        ...baseFields(),
        accountId: account.id,
        provider: 'google',
        externalId: e.id,
        calendarId: cal.id,
        title: e.summary ?? '(no title)',
        start: new Date(e.start.dateTime ?? `${e.start.date}T00:00:00`).toISOString(),
        end: new Date(e.end.dateTime ?? `${e.end.date}T00:00:00`).toISOString(),
        allDay,
        readOnly: cal.accessRole === 'reader' || cal.accessRole === 'freeBusyReader',
        createdByHeuleum: cal.id === account.writeCalendarId,
      });
    }
  }
  return out;
}

/** Write Heuleum time blocks to a dedicated "Heuleum" Google calendar. */
export async function pushBlocksToGoogle(account: CalendarAccount, tasks: Task[]) {
  let calId = account.writeCalendarId;
  if (!calId) {
    const cal = await googleApi<{ id: string }>(account, '/calendar/v3/calendars', {
      method: 'POST',
      body: JSON.stringify({ summary: 'Heuleum' }),
    });
    calId = cal.id;
    await getServices().repo.update('calendarAccount', account.id, { writeCalendarId: calId });
  }
  for (const t of tasks.filter((x) => x.scheduledStart && x.scheduledEnd && x.status !== 'done')) {
    const id = t.id.replace(/-/g, '').toLowerCase(); // Google ids: base32hex chars
    const body = JSON.stringify({
      id,
      summary: t.title,
      start: { dateTime: t.scheduledStart },
      end: { dateTime: t.scheduledEnd },
    });
    try {
      await googleApi(account, `/calendar/v3/calendars/${encodeURIComponent(calId)}/events/${id}`, {
        method: 'PUT',
        body,
      });
    } catch {
      await googleApi(account, `/calendar/v3/calendars/${encodeURIComponent(calId)}/events`, {
        method: 'POST',
        body,
      }).catch(() => {});
    }
  }
}

// ---------- iCloud CalDAV ----------
export async function connectApple(appleId: string, appPassword: string): Promise<CalendarAccount> {
  if (!isTauri) throw new Error('DESKTOP_ONLY');
  const auth = `Basic ${btoa(`${appleId}:${appPassword}`)}`;
  const home = await discoverCalDavHome('https://caldav.icloud.com', auth);
  const { repo } = getServices();
  const account: CalendarAccount = {
    ...baseFields(),
    provider: 'apple',
    label: appleId,
    credentialRef: '',
    writeCalendarId: null,
  };
  account.credentialRef = `apple:${account.id}`;
  await secrets.set(account.credentialRef, JSON.stringify({ auth, home }));
  await repo.put('calendarAccount', account);
  await useApp.getState().reload('calendarAccount');
  return account;
}

const PROPFIND = (props: string) =>
  `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`;

async function dav(url: string, method: string, auth: string, body: string, depth = '0') {
  const res = await http(url, {
    method,
    headers: { authorization: auth, depth, 'content-type': 'application/xml; charset=utf-8' },
    body,
  });
  if (!res.ok && res.status !== 207) throw new Error(`CalDAV ${res.status}`);
  return new DOMParser().parseFromString(await res.text(), 'application/xml');
}

const hrefIn = (doc: Document, tag: string) =>
  doc.getElementsByTagNameNS('DAV:', tag)[0]?.getElementsByTagNameNS('DAV:', 'href')[0]
    ?.textContent ?? null;

async function discoverCalDavHome(base: string, auth: string): Promise<string> {
  const p = await dav(`${base}/`, 'PROPFIND', auth, PROPFIND('<d:current-user-principal/>'));
  const principal = hrefIn(p, 'current-user-principal');
  if (!principal) throw new Error('CalDAV principal not found');
  const principalUrl = new URL(principal, base).toString();
  const h = await dav(principalUrl, 'PROPFIND', auth, PROPFIND('<c:calendar-home-set/>'));
  const home = h
    .getElementsByTagNameNS('urn:ietf:params:xml:ns:caldav', 'calendar-home-set')[0]
    ?.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent;
  if (!home) throw new Error('CalDAV home not found');
  return new URL(home, principalUrl).toString();
}

async function syncApple(account: CalendarAccount, from: Date, to: Date): Promise<CalendarEvent[]> {
  const raw = await secrets.get(account.credentialRef);
  if (!raw) return [];
  const { auth, home } = JSON.parse(raw) as { auth: string; home: string };
  const list = await dav(
    home,
    'PROPFIND',
    auth,
    PROPFIND('<d:displayname/><d:resourcetype/>'),
    '1',
  );
  const calendars = [...list.getElementsByTagNameNS('DAV:', 'response')]
    .filter((r) => r.getElementsByTagNameNS('urn:ietf:params:xml:ns:caldav', 'calendar').length)
    .map((r) => ({
      href: new URL(r.getElementsByTagNameNS('DAV:', 'href')[0]!.textContent!, home).toString(),
      name: r.getElementsByTagNameNS('DAV:', 'displayname')[0]?.textContent ?? '',
    }));
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const out: CalendarEvent[] = [];
  for (const cal of calendars) {
    const report = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${fmt(from)}" end="${fmt(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    const doc = await dav(cal.href, 'REPORT', auth, report, '1');
    for (const node of doc.getElementsByTagNameNS(
      'urn:ietf:params:xml:ns:caldav',
      'calendar-data',
    )) {
      for (const e of parseIcs(node.textContent ?? '')) {
        if (e.type !== 'VEVENT' || !e.start) continue;
        out.push({
          ...baseFields(),
          accountId: account.id,
          provider: 'apple',
          externalId: e.uid,
          calendarId: cal.href,
          title: e.summary || '(no title)',
          start: e.start.toISOString(),
          end: (e.end ?? e.start).toISOString(),
          allDay: e.allDay,
          readOnly: false,
          createdByHeuleum: cal.name === 'Heuleum',
        });
      }
    }
  }
  return out;
}

export async function pushBlocksToApple(account: CalendarAccount, tasks: Task[]) {
  const raw = await secrets.get(account.credentialRef);
  if (!raw) return;
  const { auth, home } = JSON.parse(raw) as { auth: string; home: string };
  const calUrl = `${home.replace(/\/$/, '')}/heuleum/`;
  await http(calUrl, {
    method: 'MKCALENDAR',
    headers: { authorization: auth, 'content-type': 'application/xml' },
    body: '<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop><d:displayname>Heuleum</d:displayname></d:prop></d:set></c:mkcalendar>',
  }).catch(() => {});
  for (const t of tasks.filter((x) => x.scheduledStart && x.scheduledEnd && x.status !== 'done')) {
    await http(`${calUrl}${t.id}.ics`, {
      method: 'PUT',
      headers: { authorization: auth, 'content-type': 'text/calendar; charset=utf-8' },
      body: buildIcsEvent({
        uid: t.id,
        summary: t.title,
        start: new Date(t.scheduledStart!),
        end: new Date(t.scheduledEnd!),
      }),
    }).catch(() => {});
  }
}

// ---------- Orchestration ----------
/** Same event on two devices → same record id, so synced copies merge instead of duplicating. */
export async function stableId(
  provider: string,
  calendarId: string,
  externalId: string,
): Promise<string> {
  const h = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${provider}|${calendarId}|${externalId}`),
    ),
  );
  const hex = [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Pull events for [-7, +35] days from every connected account and update the local copy. */
export async function syncCalendars(): Promise<number> {
  const { repo } = getServices();
  const accounts = await repo.list('calendarAccount');
  if (!accounts.length) return 0;
  const from = addDays(startOfDay(new Date()), -7);
  const to = addDays(startOfDay(new Date()), 35);
  const existing = new Map(
    (await repo.list('calendarEvent', { includeDeleted: true })).map((e) => [e.id, e]),
  );
  let count = 0;
  for (const account of accounts) {
    try {
      const fresh =
        account.provider === 'google'
          ? await syncGoogle(account, from, to)
          : await syncApple(account, from, to);
      const keep = new Set<string>();
      const writes: CalendarEvent[] = [];
      for (const e of fresh) {
        const id = await stableId(e.provider, e.calendarId, e.externalId);
        keep.add(id);
        const old = existing.get(id);
        const next: CalendarEvent = old
          ? {
              ...old,
              title: e.title,
              start: e.start,
              end: e.end,
              allDay: e.allDay,
              readOnly: e.readOnly,
              deletedAt: null,
            }
          : { ...e, id };
        if (!old || JSON.stringify(old) !== JSON.stringify(next)) writes.push(next);
      }
      await repo.putMany('calendarEvent', writes, 'remote');
      // Events of this provider's calendars that vanished inside the window were deleted upstream.
      const calendars = new Set(fresh.map((e) => e.calendarId));
      for (const old of existing.values()) {
        const inWindow = new Date(old.start) >= from && new Date(old.start) <= to;
        if (
          !old.deletedAt &&
          old.provider === account.provider &&
          calendars.has(old.calendarId) &&
          inWindow &&
          !keep.has(old.id)
        ) {
          await repo.remove('calendarEvent', old.id, 'remote');
        }
      }
      if (useApp.getState().settings.timeBlocking) {
        const tasks = useApp.getState().tasks;
        if (account.provider === 'google') await pushBlocksToGoogle(account, tasks).catch(() => {});
        else await pushBlocksToApple(account, tasks).catch(() => {});
      }
      count += fresh.length;
    } catch (e) {
      console.warn('Calendar sync failed', account.provider, e);
    }
  }
  return count;
}

export async function disconnectCalendar(account: CalendarAccount) {
  const { repo } = getServices();
  await secrets.set(account.credentialRef, null);
  await repo.remove('calendarAccount', account.id);
  const events = await repo.list('calendarEvent');
  for (const e of events.filter((x) => x.provider === account.provider && !x.createdByHeuleum))
    await repo.remove('calendarEvent', e.id, 'remote');
  await useApp.getState().reload('calendarAccount');
}
