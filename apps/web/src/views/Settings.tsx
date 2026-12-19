import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  AutopilotLevel,
  MotionLevel,
  MulModelSize,
  Settings as SettingsT,
  ThemeMode,
} from '@heuleum/core';
import { LANGUAGES, i18next, useTranslation, type Lang } from '@heuleum/i18n';
import { Button, GlassDialog, Kbd, LogoMark, Segmented, Switch, cx, toast } from '@heuleum/ui';
import { Download, FileUp, KeyRound, LogOut } from 'lucide-react';
import { useApp } from '../state/store';
import { exportJson, updateSettings } from '../state/actions';
import { getServices } from '../state/services';
import { isTauri, keyLabel, platform } from '../platform';
import { ModelCard } from '../components/MulPanel';
import * as sync from '../lib/sync';
import {
  commitImport,
  previewCount,
  previewFile,
  previewGoogleTasks,
  previewReminders,
  remindersBridgeAvailable,
  type ImportPreview,
} from '../lib/importers';

const VERSION = '0.1.0';
const ACCENTS = ['#FF0257', '#3ED6A8', '#7C6CFF', '#FF8A3D', '#2FA8FF'];

export function Settings() {
  const { t } = useTranslation();
  const s = useApp((x) => x.settings);
  const set = (patch: Partial<SettingsT>) => void updateSettings(patch);

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-4 pb-16">
      <h1 className="px-1 text-[28px] font-bold tracking-[-0.02em]">{t('settings.title')}</h1>

      <Section title={t('settings.appearance')}>
        <Row label={t('settings.language')}>
          <select
            className="h-9 rounded-pill bg-hover px-3 text-[14px] outline-none"
            value={s.language}
            onChange={(e) => {
              const v = e.target.value as Lang | 'auto';
              set({ language: v });
              void i18next.changeLanguage(v === 'auto' ? undefined : v);
            }}
          >
            <option value="auto">{t('settings.languageAuto')}</option>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label={t('settings.theme')}>
          <Segmented<ThemeMode>
            label="theme"
            value={s.theme}
            onChange={(v) => set({ theme: v })}
            options={(['system', 'light', 'dark', 'custom'] as const).map((v) => ({
              value: v,
              label: t(`settings.themes.${v}`),
            }))}
          />
        </Row>
        <Row label={t('settings.accent')}>
          <div className="flex items-center gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                aria-label={c}
                aria-pressed={s.accent === c}
                onClick={() => set({ accent: c })}
                className={cx(
                  'h-7 w-7 rounded-full transition-transform',
                  s.accent === c && 'scale-110 ring-2 ring-offset-2 ring-offset-transparent',
                )}
                style={{ background: c, ['--tw-ring-color' as string]: c }}
              />
            ))}
            <input
              type="color"
              aria-label={t('settings.accentCustom')}
              value={s.accent}
              onChange={(e) => set({ accent: e.target.value })}
              className="h-7 w-7 cursor-pointer appearance-none overflow-hidden rounded-full border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
            />
          </div>
        </Row>
        {s.theme === 'custom' && (
          <Row label={t('settings.background')} hint={t('settings.backgroundHint')}>
            <input
              defaultValue={s.background ?? ''}
              onBlur={(e) => set({ background: e.target.value.trim() || null })}
              className="h-9 w-56 rounded-pill bg-hover px-3 text-[13px] outline-none"
              placeholder="linear-gradient(…)"
            />
          </Row>
        )}
        <Row label={t('settings.glass')}>
          <input
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={s.glassIntensity}
            onChange={(e) => set({ glassIntensity: Number(e.target.value) })}
            className="heu-range w-44"
          />
        </Row>
        <Row label={t('settings.motion')}>
          <Segmented<MotionLevel>
            label="motion"
            value={s.motion}
            onChange={(v) => set({ motion: v })}
            options={[
              { value: 'subtle', label: t('settings.motionSubtle') },
              { value: 'rich', label: t('settings.motionRich') },
            ]}
          />
        </Row>
        <Toggle
          label={t('settings.flow')}
          hint={t('settings.flowHint')}
          value={s.flowBackground}
          onChange={(v) => set({ flowBackground: v })}
        />
        <Toggle
          label={t('settings.reduceTransparency')}
          value={s.reduceTransparency}
          onChange={(v) => set({ reduceTransparency: v })}
        />
        <Toggle
          label={t('settings.sounds')}
          value={s.sounds}
          onChange={(v) => set({ sounds: v })}
        />
      </Section>

      <Section title={t('settings.planning')}>
        <Toggle
          label={t('settings.timeBlocking')}
          hint={t('settings.timeBlockingHint')}
          value={s.timeBlocking}
          onChange={(v) => set({ timeBlocking: v })}
        />
        <Row label={t('settings.workday')}>
          <TimeRange
            start={s.workdayStart}
            end={s.workdayEnd}
            onChange={(a, b) => set({ workdayStart: a, workdayEnd: b })}
          />
        </Row>
        <Row label={t('settings.energy')}>
          <TimeRange
            start={s.energyWindows[0]?.start ?? '09:00'}
            end={s.energyWindows[0]?.end ?? '12:00'}
            onChange={(a, b) => set({ energyWindows: [{ start: a, end: b }] })}
          />
        </Row>
        <Row label={t('settings.buffer')}>
          <NumberInput
            value={s.bufferMinutes}
            min={0}
            max={60}
            step={5}
            onChange={(v) => set({ bufferMinutes: v })}
            suffix="min"
          />
        </Row>
        <Row label={t('settings.defaultEstimate')}>
          <NumberInput
            value={s.defaultEstimateMinutes}
            min={5}
            max={240}
            step={5}
            onChange={(v) => set({ defaultEstimateMinutes: v })}
            suffix="min"
          />
        </Row>
      </Section>

      <Section title={t('settings.mulSection')}>
        <Row label={t('settings.autopilot')} hint={t('settings.autopilotHint')}>
          <Segmented<AutopilotLevel>
            label="autopilot"
            value={s.autopilot}
            onChange={(v) => {
              set({ autopilot: v });
              getServices().autopilot.level = v;
            }}
            options={[
              { value: 'full', label: t('settings.autopilotFull') },
              { value: 'suggest', label: t('settings.autopilotSuggest') },
              { value: 'off', label: t('settings.autopilotOff') },
            ]}
          />
        </Row>
        <Row label={t('settings.model')}>
          <Segmented<MulModelSize>
            label="model"
            value={s.mulModel}
            onChange={(v) => set({ mulModel: v })}
            options={[
              { value: 'light', label: t('settings.modelLight') },
              { value: 'default', label: t('settings.modelDefault') },
              { value: 'smart', label: t('settings.modelSmart') },
            ]}
          />
        </Row>
        <ModelCard />
      </Section>

      <Section title={t('settings.rituals')}>
        <Row label={t('settings.morningTime')}>
          <TimeInput value={s.morningRitualTime} onChange={(v) => set({ morningRitualTime: v })} />
        </Row>
        <Row label={t('settings.eveningTime')}>
          <TimeInput value={s.eveningRitualTime} onChange={(v) => set({ eveningRitualTime: v })} />
        </Row>
        <Row label={t('settings.weeklyDay')}>
          <select
            value={s.weeklyReviewDay}
            onChange={(e) => set({ weeklyReviewDay: Number(e.target.value) })}
            className="h-9 rounded-pill bg-hover px-3 text-[14px] outline-none"
          >
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <option key={d} value={d}>
                {new Intl.DateTimeFormat(i18next.language, { weekday: 'long' }).format(
                  new Date(2024, 0, 7 + d),
                )}
              </option>
            ))}
          </select>
        </Row>
      </Section>

      <Section title={t('settings.notifications')}>
        <Toggle
          label={t('settings.nudges')}
          hint={t('settings.nudgesHint')}
          value={s.nudges}
          onChange={(v) => set({ nudges: v })}
        />
        <Row label={t('settings.quietHours')}>
          <TimeRange
            start={s.quietHoursStart}
            end={s.quietHoursEnd}
            onChange={(a, b) => set({ quietHoursStart: a, quietHoursEnd: b })}
          />
        </Row>
      </Section>

      <Section title={isTauri ? t('settings.desktop') : t('settings.capture')}>
        {isTauri ? (
          <>
            <Row label={t('settings.hotkey')}>
              <HotkeyInput value={s.captureHotkey} onChange={(v) => set({ captureHotkey: v })} />
            </Row>
            <Toggle
              label={t('settings.launchAtStartup')}
              value={s.launchAtStartup}
              onChange={(v) => {
                set({ launchAtStartup: v });
                void platform.setAutostart(v);
              }}
            />
            <Toggle
              label={t('settings.island')}
              value={s.islandEnabled}
              onChange={(v) => {
                set({ islandEnabled: v });
                void platform.setIsland(v);
              }}
            />
          </>
        ) : (
          <p className="text-[14px] text-fg-2">
            {t('onboarding.step2Web')} <Kbd>N</Kbd> · <Kbd>{keyLabel('K')}</Kbd>
          </p>
        )}
      </Section>

      <Section title={t('settings.focusSection')}>
        {!platform.canBlock && <p className="text-[13px] text-fg-3">{t('focus.blockWebNote')}</p>}
        <ListInput
          label={t('settings.blockedSites')}
          value={s.blockedSites}
          onChange={(v) => set({ blockedSites: v })}
        />
        <ListInput
          label={t('settings.blockedApps')}
          value={s.blockedApps}
          onChange={(v) => set({ blockedApps: v })}
        />
      </Section>

      <AccountSection />
      <ImportSection />

      <Section title={t('settings.data')}>
        <Button
          variant="soft"
          icon={<Download size={16} />}
          className="self-start"
          onClick={() => void exportJson()}
        >
          {t('settings.export')}
        </Button>
      </Section>

      <Section title={t('settings.about')}>
        <div className="flex items-center gap-3">
          <LogoMark size={36} />
          <div>
            <p className="font-semibold">Heuleum · {t('app.tagline')}</p>
            <p className="text-[13px] text-fg-3">
              {t('settings.version', { v: VERSION })} · {t('settings.license')}
            </p>
          </div>
        </div>
      </Section>
    </div>
  );
}

// ---------- Account & encrypted sync ----------
function AccountSection() {
  const { t } = useTranslation();
  const status = useApp((x) => x.syncStatus);
  const [session, setSession] = useState<Session | null>(null);
  const [hasEnvelope, setHasEnvelope] = useState<boolean | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [recovery, setRecovery] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!sync.syncConfigured()) return;
    void sync.getSession().then(setSession);
    return sync.onAuthChange(setSession);
  }, []);
  useEffect(() => {
    if (session && status === 'off')
      void sync
        .remoteEnvelope()
        .then((e) => setHasEnvelope(Boolean(e)))
        .catch(() => setHasEnvelope(null));
  }, [session, status]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast({ tone: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  if (!sync.syncConfigured()) {
    return (
      <Section title={t('settings.account')}>
        <p className="text-[14px] text-fg-3">{t('settings.supabaseMissing')}</p>
      </Section>
    );
  }

  return (
    <Section title={t('settings.account')}>
      {!session ? (
        <>
          <p className="text-[14px] text-fg-2">{t('settings.signInHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="soft" onClick={() => void run(() => sync.signInWithOAuth('google'))}>
              {t('settings.google')}
            </Button>
            <Button variant="soft" onClick={() => void run(() => sync.signInWithOAuth('apple'))}>
              {t('settings.apple')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('settings.email')}
              className="h-10 flex-1 rounded-pill bg-hover px-4 outline-none"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('settings.password')}
              className="h-10 w-40 rounded-pill bg-hover px-4 outline-none"
            />
          </div>
          <div className="flex gap-2">
            <Button
              disabled={busy || !email}
              variant="primary"
              onClick={() =>
                void run(() =>
                  password
                    ? sync.signInWithPassword(email, password)
                    : sync.signInWithMagicLink(email).then(() => toast({ message: '✓' })),
                )
              }
            >
              {password ? t('settings.signIn') : t('settings.sendLink')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Row label={session.user.email ?? ''} hint={t(`settings.syncStatus.${status}`)}>
            <Button
              variant="ghost"
              size="sm"
              icon={<LogOut size={14} />}
              onClick={() => void run(sync.signOut)}
            >
              {t('settings.signOut')}
            </Button>
          </Row>
          {status === 'off' && hasEnvelope !== null && (
            <div className="flex flex-col gap-2 rounded-[20px] bg-hover p-4">
              <p className="flex items-center gap-2 text-[15px] font-medium">
                <KeyRound size={16} /> {t('settings.passphrase')}
              </p>
              <p className="text-[12px] text-fg-3">{t('settings.passphraseHint')}</p>
              {hasEnvelope && useRecovery ? (
                <input
                  value={recovery}
                  onChange={(e) => setRecovery(e.target.value)}
                  placeholder="XXXX-XXXX-…"
                  className="h-10 rounded-pill bg-[var(--heu-glass-strong)] px-4 font-mono text-[13px] outline-none"
                />
              ) : null}
              <input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder={t('settings.passphrase')}
                className="h-10 rounded-pill bg-[var(--heu-glass-strong)] px-4 outline-none"
              />
              {(!hasEnvelope || useRecovery) && (
                <input
                  type="password"
                  value={pass2}
                  onChange={(e) => setPass2(e.target.value)}
                  placeholder={t('settings.passphraseRepeat')}
                  className="h-10 rounded-pill bg-[var(--heu-glass-strong)] px-4 outline-none"
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  disabled={
                    busy || pass.length < 8 || ((!hasEnvelope || useRecovery) && pass !== pass2)
                  }
                  onClick={() =>
                    void run(async () => {
                      if (!hasEnvelope) setShownKey(await sync.setupSync(pass));
                      else if (useRecovery)
                        await sync.unlockSync({ recoveryKey: recovery, newPassphrase: pass });
                      else await sync.unlockSync({ passphrase: pass });
                      setPass('');
                      setPass2('');
                    })
                  }
                >
                  {hasEnvelope ? t('settings.unlockSync') : t('settings.setupSync')}
                </Button>
                {hasEnvelope && (
                  <Button variant="ghost" size="sm" onClick={() => setUseRecovery(!useRecovery)}>
                    {t('settings.useRecovery')}
                  </Button>
                )}
              </div>
            </div>
          )}
          {status !== 'off' && (
            <Button
              variant="soft"
              size="sm"
              className="self-start"
              onClick={() => void sync.syncNow()}
            >
              {t('calendar.syncNow')}
            </Button>
          )}
        </>
      )}
      <GlassDialog
        open={shownKey !== null}
        onOpenChange={() => {}}
        title={t('settings.recoveryTitle')}
        description={t('settings.recoveryBody')}
      >
        <div className="flex flex-col gap-4">
          <code className="select-all break-all rounded-[16px] bg-hover p-4 text-center font-mono text-[15px] tracking-wider">
            {shownKey}
          </code>
          <div className="flex justify-end gap-2">
            <Button
              variant="soft"
              icon={<Download size={16} />}
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(
                  new Blob([`Heuleum recovery key\n\n${shownKey}\n`], { type: 'text/plain' }),
                );
                a.download = 'heuleum-recovery-key.txt';
                a.click();
              }}
            >
              {t('settings.recoveryDownload')}
            </Button>
            <Button variant="primary" onClick={() => setShownKey(null)}>
              {t('settings.recoveryConfirm')}
            </Button>
          </div>
        </div>
      </GlassDialog>
    </Section>
  );
}

// ---------- Import ----------
function ImportSection() {
  const { t } = useTranslation();
  const hasGoogle = useApp((x) => x.calendarAccounts.some((a) => a.provider === 'google'));
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const open = (p: ImportPreview) => {
    setPreview(p);
    setPicked(p.lists.map((l) => l.name));
  };
  const fail = (e: unknown) =>
    toast({ tone: 'error', message: e instanceof Error ? e.message : String(e) });

  return (
    <Section title={t('settings.import')}>
      <div className="flex flex-wrap gap-2">
        {hasGoogle && (
          <Button variant="soft" onClick={() => void previewGoogleTasks().then(open, fail)}>
            {t('settings.importGoogleTasks')}
          </Button>
        )}
        {remindersBridgeAvailable() && (
          <Button variant="soft" onClick={() => void previewReminders().then(open, fail)}>
            {t('settings.importReminders')}
          </Button>
        )}
        <Button variant="soft" icon={<FileUp size={16} />} onClick={() => file.current?.click()}>
          {t('settings.importFile')}
        </Button>
        <input
          ref={file}
          type="file"
          accept=".ics,.csv,text/calendar,text/csv"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void previewFile(f).then(open, fail);
            e.target.value = '';
          }}
        />
      </div>
      <GlassDialog
        open={preview !== null}
        onOpenChange={(o) => !o && setPreview(null)}
        title={t('settings.import')}
        description={
          preview
            ? t('settings.importPreview', {
                count: previewCount(preview),
                lists: preview.lists.length,
              })
            : ''
        }
      >
        <div className="flex max-h-[50vh] flex-col gap-1 overflow-auto">
          {preview?.lists.map((l) => (
            <label
              key={l.name}
              className="flex items-center justify-between gap-3 rounded-pill px-3 py-2 hover:bg-hover"
            >
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={picked.includes(l.name)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked ? [...picked, l.name] : picked.filter((n) => n !== l.name),
                    )
                  }
                  className="accent-[var(--heu-accent)]"
                />
                {l.name}
              </span>
              <span className="tabular text-[13px] text-fg-3">{l.items.length}</span>
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setPreview(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!picked.length}
            onClick={() =>
              void commitImport(preview!, picked).then((n) => {
                toast({ tone: 'success', message: t('settings.importDone', { count: n }) });
                setPreview(null);
              }, fail)
            }
          >
            {t('common.add')}
          </Button>
        </div>
      </GlassDialog>
    </Section>
  );
}

// ---------- Building blocks ----------
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="glass flex flex-col gap-4 p-5">
      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-fg-3">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[15px] font-medium">{label}</p>
        {hint && <p className="max-w-[420px] text-[12px] text-fg-3">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Row label={label} hint={hint}>
      <Switch checked={value} onChange={onChange} label={label} />
    </Row>
  );
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="time"
      value={value}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      className="h-9 rounded-pill bg-hover px-3 tabular text-[14px] outline-none"
    />
  );
}

function TimeRange({
  start,
  end,
  onChange,
}: {
  start: string;
  end: string;
  onChange: (a: string, b: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <TimeInput value={start} onChange={(v) => onChange(v, end)} />
      <span className="text-fg-3">–</span>
      <TimeInput value={end} onChange={(v) => onChange(start, v)} />
    </div>
  );
}

function NumberInput({
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-fg-3">
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, v)));
        }}
        className="h-9 w-20 rounded-pill bg-hover px-3 text-center tabular text-[14px] text-fg outline-none"
      />
      {suffix}
    </label>
  );
}

function ListInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[15px] font-medium">{label}</span>
      <textarea
        defaultValue={value.join('\n')}
        placeholder={t('settings.onePerLine')}
        rows={3}
        onBlur={(e) =>
          onChange(
            e.target.value
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
          )
        }
        className="resize-y rounded-[18px] bg-hover px-4 py-3 font-mono text-[13px] outline-none"
      />
    </label>
  );
}

function HotkeyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  return (
    <button
      className={cx(
        'h-9 min-w-36 rounded-pill px-4 text-[13px] font-medium',
        recording ? 'bg-accent-soft text-accent' : 'bg-hover',
      )}
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === 'Escape') return setRecording(false);
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        const mods = [
          e.metaKey && 'CommandOrControl',
          e.ctrlKey && !e.metaKey && 'Control',
          e.altKey && 'Alt',
          e.shiftKey && 'Shift',
        ].filter(Boolean);
        if (!mods.length) return;
        const key = e.code.startsWith('Key')
          ? e.code.slice(3)
          : e.code.startsWith('Digit')
            ? e.code.slice(5)
            : e.code;
        onChange([...mods, key].join('+'));
        setRecording(false);
      }}
    >
      {recording ? t('settings.hotkeyRecord') : value}
    </button>
  );
}
