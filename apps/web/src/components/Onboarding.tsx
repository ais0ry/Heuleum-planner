/** First run: four calm steps. Every extra is optional and skippable. */
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LANGUAGES, i18next, useTranslation, type Lang } from '@heuleum/i18n';
import { Button, FlowBackground, Kbd, LogoMark, Segmented, Switch } from '@heuleum/ui';
import type { MotionLevel, ThemeMode } from '@heuleum/core';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../state/store';
import { seedSamples, updateSettings } from '../state/actions';
import { isTauri, platform } from '../platform';
import { CaptureBar } from './CaptureBar';
import { ModelCard } from './MulPanel';
import { googleConfigured, connectGoogle } from '../lib/calendar';

export function Onboarding() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const [step, setStep] = useState(0);
  const [samples, setSamples] = useState(true);
  const finish = async () => {
    if (samples) await seedSamples();
    await updateSettings({ onboarded: true });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <FlowBackground paused={settings.motion === 'subtle'} />
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          className="glass-strong relative z-10 flex w-[min(520px,100%)] flex-col gap-6 rounded-[36px] p-8"
        >
          {step === 0 && (
            <div className="flex flex-col items-center gap-6 py-6 text-center">
              <motion.div
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 180, damping: 14, delay: 0.1 }}
              >
                <LogoMark size={88} />
              </motion.div>
              <div>
                <h1 className="text-[34px] font-bold tracking-[-0.03em]">Heuleum</h1>
                <p className="mt-1 text-[17px] text-fg-2">{t('onboarding.welcome')}</p>
              </div>
              <Button
                variant="primary"
                size="lg"
                icon={<ArrowRight size={18} />}
                onClick={() => setStep(1)}
              >
                {t('onboarding.start')}
              </Button>
            </div>
          )}

          {step === 1 && (
            <>
              <h2 className="text-[24px] font-bold tracking-tight">{t('onboarding.step1')}</h2>
              <Field label={t('settings.language')}>
                <select
                  className="h-10 rounded-pill bg-hover px-4 outline-none"
                  value={settings.language}
                  onChange={(e) => {
                    const v = e.target.value as Lang | 'auto';
                    void updateSettings({ language: v });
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
              </Field>
              <Field label={t('settings.theme')}>
                <Segmented<ThemeMode>
                  label="theme"
                  value={settings.theme}
                  onChange={(v) => void updateSettings({ theme: v })}
                  options={(['system', 'light', 'dark'] as const).map((v) => ({
                    value: v,
                    label: t(`settings.themes.${v}`),
                  }))}
                />
              </Field>
              <Field label={t('settings.motion')}>
                <Segmented<MotionLevel>
                  label="motion"
                  value={settings.motion}
                  onChange={(v) => void updateSettings({ motion: v })}
                  options={[
                    { value: 'subtle', label: t('settings.motionSubtle') },
                    { value: 'rich', label: t('settings.motionRich') },
                  ]}
                />
              </Field>
              <Nav onBack={() => setStep(0)} onNext={() => setStep(2)} />
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="text-[24px] font-bold tracking-tight">{t('onboarding.step2')}</h2>
              <p className="text-[15px] text-fg-2">
                {isTauri ? t('onboarding.step2Hint') : t('onboarding.step2Web')}{' '}
                {isTauri && <Kbd>{settings.captureHotkey}</Kbd>}
              </p>
              <CaptureBar variant="inline" placeholder={t('onboarding.tryIt')} autoFocus />
              <Nav onBack={() => setStep(1)} onNext={() => setStep(3)} />
            </>
          )}

          {step === 3 && (
            <>
              <div>
                <h2 className="text-[24px] font-bold tracking-tight">{t('onboarding.step3')}</h2>
                <p className="mt-1 text-[14px] text-fg-3">{t('onboarding.step3Hint')}</p>
              </div>
              <ModelCard />
              {googleConfigured && (
                <Button variant="soft" onClick={() => void connectGoogle().catch(() => {})}>
                  {t('calendar.google')}
                </Button>
              )}
              <Row label={t('settings.timeBlocking')} hint={t('settings.timeBlockingHint')}>
                <Switch
                  checked={settings.timeBlocking}
                  onChange={(v) => void updateSettings({ timeBlocking: v })}
                  label={t('settings.timeBlocking')}
                />
              </Row>
              {isTauri && (
                <Row label={t('settings.launchAtStartup')}>
                  <Switch
                    checked={settings.launchAtStartup}
                    onChange={(v) => {
                      void updateSettings({ launchAtStartup: v });
                      void platform.setAutostart(v);
                    }}
                    label={t('settings.launchAtStartup')}
                  />
                </Row>
              )}
              <Row label={t('onboarding.samples')}>
                <Switch checked={samples} onChange={setSamples} label={t('onboarding.samples')} />
              </Row>
              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(2)}>
                  {t('common.back')}
                </Button>
                <Button variant="primary" size="lg" onClick={() => void finish()}>
                  {t('onboarding.finish')}
                </Button>
              </div>
            </>
          )}
          <div className="flex justify-center gap-1.5" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={
                  i === step
                    ? 'h-1.5 w-5 rounded-pill bg-accent'
                    : 'h-1.5 w-1.5 rounded-pill bg-hairline'
                }
              />
            ))}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-[15px] font-medium">{label}</span>
      {children}
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-[15px] font-medium">{label}</p>
        {hint && <p className="text-[12px] text-fg-3">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Nav({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex justify-between">
      <Button variant="ghost" onClick={onBack}>
        {t('common.back')}
      </Button>
      <Button variant="primary" icon={<ArrowRight size={16} />} onClick={onNext}>
        {t('common.next')}
      </Button>
    </div>
  );
}
