import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as RSwitch from '@radix-ui/react-switch';
import * as RDialog from '@radix-ui/react-dialog';
import * as RTooltip from '@radix-ui/react-tooltip';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useMotionPrefs } from './motion';

export const cx = clsx;

// ---------- Glass ----------
export const GlassPanel = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { strong?: boolean }
>(function GlassPanel({ className, strong, ...rest }, ref) {
  return (
    <div
      ref={ref}
      className={cx(strong ? 'glass-strong rounded-[20px]' : 'glass', className)}
      {...rest}
    />
  );
});

// ---------- Buttons ----------
type ButtonVariant = 'primary' | 'soft' | 'ghost' | 'jade' | 'outline';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white shadow-[0_8px_24px_-8px_var(--heu-accent-glow)] hover:brightness-110',
  soft: 'bg-accent-soft text-accent hover:bg-[color-mix(in_oklab,var(--heu-accent)_22%,transparent)]',
  ghost: 'text-fg-2 hover:bg-hover hover:text-fg',
  jade: 'bg-jade text-[#04231a] hover:brightness-105',
  outline: 'border border-hairline text-fg hover:bg-hover',
};
const sizes = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-[15px] gap-2',
  lg: 'h-12 px-6 text-[17px] gap-2.5',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'soft', size = 'md', icon, className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cx(
        'inline-flex select-none items-center justify-center rounded-pill font-medium transition-[background,color,filter,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm' | 'md' }
>(function IconButton({ label, size = 'md', className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex items-center justify-center rounded-pill text-fg-2 transition-colors hover:bg-hover hover:text-fg active:scale-95',
        size === 'sm' ? 'h-7 w-7' : 'h-9 w-9',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

// ---------- Chips ----------
export function Chip({
  children,
  tone = 'accent',
  onRemove,
  removeLabel = 'Remove',
  className,
}: {
  children: ReactNode;
  tone?: 'accent' | 'jade' | 'neutral';
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}) {
  const { fast } = useMotionPrefs();
  const toneClass = {
    accent: 'bg-accent-soft text-accent',
    jade: 'bg-jade-soft text-jade-strong',
    neutral: 'bg-hover text-fg-2',
  }[tone];
  return (
    <motion.span
      layout
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={fast}
      className={cx(
        'inline-flex h-7 items-center gap-1 rounded-pill px-2.5 text-[13px] font-medium',
        toneClass,
        className,
      )}
    >
      {children}
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="-mr-1 rounded-pill p-0.5 opacity-60 hover:opacity-100"
        >
          <X size={12} />
        </button>
      )}
    </motion.span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-hairline bg-hover px-1.5 font-sans text-[11px] font-medium text-fg-2">
      {children}
    </kbd>
  );
}

// ---------- Switch / Segmented ----------
export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <RSwitch.Root
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      className="relative h-[26px] w-[44px] shrink-0 rounded-pill bg-hairline transition-colors data-[state=checked]:bg-accent"
    >
      <RSwitch.Thumb className="block h-[22px] w-[22px] translate-x-[2px] rounded-pill bg-white shadow transition-transform duration-200 data-[state=checked]:translate-x-[20px]" />
    </RSwitch.Root>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  const { fast } = useMotionPrefs();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-pill bg-hover p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'relative h-8 rounded-pill px-3.5 text-[13px] font-medium transition-colors',
            value === o.value ? 'text-fg' : 'text-fg-3 hover:text-fg-2',
          )}
        >
          {value === o.value && (
            <motion.span
              layoutId={`seg-${label}`}
              transition={fast}
              className="absolute inset-0 rounded-pill bg-[var(--heu-glass-strong)] shadow-sm"
            />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- Dot motif ----------
export function Dot({
  size = 10,
  pulse,
  className,
  color,
}: {
  size?: number;
  pulse?: boolean;
  className?: string;
  color?: string;
}) {
  return (
    <span
      aria-hidden
      className={cx('inline-block shrink-0 rounded-pill', className)}
      style={{
        width: size,
        height: size,
        background: color ?? 'var(--heu-accent)',
        animation: pulse ? 'heu-pulse 1.6s ease-in-out infinite' : undefined,
      }}
    />
  );
}

export function DotLoader({ label = 'Loading' }: { label?: string }) {
  return (
    <span role="status" aria-label={label} className="inline-flex items-end gap-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2 w-2 rounded-pill bg-accent"
          style={{ animation: `heu-bounce 1s ${i * 0.12}s ease-in-out infinite` }}
        />
      ))}
    </span>
  );
}

/** Mul's avatar: the logo dot. Ripples while thinking; jade when calm/done. */
export function MulAvatar({
  thinking,
  calm,
  size = 28,
}: {
  thinking?: boolean;
  calm?: boolean;
  size?: number;
}) {
  const color = calm ? 'var(--heu-jade)' : 'var(--heu-accent)';
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {thinking &&
        [0, 0.5].map((d) => (
          <span
            key={d}
            className="absolute inset-0 rounded-pill"
            style={{
              border: `2px solid ${color}`,
              animation: `heu-ripple 1.4s ${d}s ease-out infinite`,
            }}
          />
        ))}
      <span
        className="rounded-pill"
        style={{
          width: size * 0.55,
          height: size * 0.55,
          background: color,
          boxShadow: `0 0 16px ${color}`,
        }}
      />
    </span>
  );
}

/** Completion checkbox: the dot drops in, then a brief jade glow. */
export function TaskCheck({
  checked,
  onChange,
  label,
  priority,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  priority?: 1 | 2 | 3 | 4;
}) {
  const { rich, fast } = useMotionPrefs();
  const ring =
    priority === 1
      ? 'var(--heu-accent)'
      : priority === 2
        ? 'color-mix(in oklab, var(--heu-accent) 60%, var(--heu-fg-3))'
        : 'var(--heu-fg-3)';
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className="relative flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-pill border-2 transition-colors"
      style={{ borderColor: checked ? 'var(--heu-jade)' : ring }}
    >
      <AnimatePresence>
        {checked && (
          <motion.span
            key="dot"
            initial={{ y: rich ? -26 : -10, scale: 0.6, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={rich ? { type: 'spring', stiffness: 700, damping: 18 } : fast}
            className="h-[10px] w-[10px] rounded-pill bg-jade"
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {checked && (
          <motion.span
            key="glow"
            initial={{ opacity: 0.8, scale: 1 }}
            animate={{ opacity: 0, scale: 2.4 }}
            transition={{ duration: 0.6 }}
            className="pointer-events-none absolute inset-0 rounded-pill bg-jade"
          />
        )}
      </AnimatePresence>
    </button>
  );
}

// ---------- Progress ----------
export function ProgressPill({
  value,
  tone = 'accent',
  label,
  className,
}: {
  value: number;
  tone?: 'accent' | 'jade' | 'warn';
  label?: string;
  className?: string;
}) {
  const v = Math.max(0, Math.min(1, value));
  const color =
    tone === 'jade' ? 'var(--heu-jade)' : tone === 'warn' ? '#ffb020' : 'var(--heu-accent)';
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      className={cx('h-2 w-full overflow-hidden rounded-pill bg-hairline', className)}
    >
      <motion.div
        className="h-full rounded-pill"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${v * 100}%` }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 44,
  stroke = 5,
  color = 'var(--heu-accent)',
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--heu-hairline)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, value))) }}
        />
      </svg>
      <span className="absolute text-[11px] font-semibold tabular">{children}</span>
    </span>
  );
}

// ---------- Background / logo ----------
export function FlowBackground({ paused, image }: { paused?: boolean; image?: string | null }) {
  return (
    <div
      className="heu-flow"
      data-paused={paused ? 'true' : 'false'}
      aria-hidden
      style={
        image
          ? {
              backgroundImage:
                image.startsWith('linear') || image.startsWith('radial') ? image : `url(${image})`,
              backgroundSize: 'cover',
            }
          : undefined
      }
    >
      <i />
    </div>
  );
}

export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="430 470 1300 1060"
      width={size * 1.23}
      height={size}
      className={className}
      aria-label="Heuleum"
      role="img"
    >
      <g fill="var(--heu-accent)">
        <rect x="430" y="470" width="300" height="1060" rx="150" />
        <rect x="1050" y="470" width="300" height="1060" rx="150" />
        <rect x="430" y="850" width="920" height="300" rx="150" />
        <circle cx="1580" cy="1380" r="150" />
      </g>
    </svg>
  );
}

// ---------- Dialog / Tooltip ----------
export function GlassDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  hideTitle,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  hideTitle?: boolean;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-40 bg-black/25"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
            </RDialog.Overlay>
            <RDialog.Content
              asChild
              forceMount
              aria-describedby={description ? undefined : undefined}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 4 }}
                className={cx(
                  'glass-strong fixed left-1/2 top-[12vh] z-50 w-[min(560px,92vw)] -translate-x-1/2 rounded-[28px] p-6',
                  className,
                )}
              >
                <RDialog.Title
                  className={cx('text-[22px] font-semibold tracking-tight', hideTitle && 'sr-only')}
                >
                  {title}
                </RDialog.Title>
                {description ? (
                  <RDialog.Description className="mt-1 text-fg-2">
                    {description}
                  </RDialog.Description>
                ) : (
                  <RDialog.Description className="sr-only">{title}</RDialog.Description>
                )}
                {children}
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

export function Tip({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <RTooltip.Root delayDuration={400}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          sideOffset={6}
          className="glass-strong z-50 rounded-pill px-3 py-1.5 text-[12px] text-fg-2"
        >
          {label}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
export const TipProvider = RTooltip.Provider;

// ---------- Empty states ----------
/** Small water-themed illustrations, inline SVG (no assets). */
export function EmptyArt({
  kind = 'calm',
}: {
  kind?: 'calm' | 'done' | 'search' | 'sun' | 'moon';
}) {
  const accent = 'var(--heu-accent)';
  const jade = 'var(--heu-jade)';
  return (
    <svg width="120" height="84" viewBox="0 0 120 84" aria-hidden>
      <path
        d="M8 62 Q30 52 52 62 T96 62 T120 60"
        fill="none"
        stroke="var(--heu-hairline)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M0 72 Q24 64 48 72 T96 72 T120 70"
        fill="none"
        stroke="var(--heu-hairline)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {kind === 'done' && <circle cx="60" cy="34" r="14" fill={jade} opacity="0.9" />}
      {kind === 'calm' && (
        <g>
          <rect x="40" y="14" width="10" height="34" rx="5" fill={accent} />
          <rect x="62" y="14" width="10" height="34" rx="5" fill={accent} />
          <rect x="40" y="27" width="32" height="10" rx="5" fill={accent} />
          <circle cx="82" cy="44" r="5" fill={accent}>
            <animate attributeName="cy" values="40;48;40" dur="3s" repeatCount="indefinite" />
          </circle>
        </g>
      )}
      {kind === 'search' && (
        <g fill="none" stroke={accent} strokeWidth="5" strokeLinecap="round">
          <circle cx="56" cy="30" r="14" />
          <path d="M66 40 L76 50" />
        </g>
      )}
      {kind === 'sun' && <circle cx="60" cy="36" r="16" fill={accent} opacity="0.85" />}
      {kind === 'moon' && <path d="M66 18 a18 18 0 1 0 10 30 a14 14 0 1 1 -10 -30z" fill={jade} />}
    </svg>
  );
}

export function EmptyState({
  kind,
  title,
  hint,
  action,
}: {
  kind?: 'calm' | 'done' | 'search' | 'sun' | 'moon';
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center gap-2 px-6 py-10 text-center"
    >
      <EmptyArt kind={kind} />
      <p className="text-[17px] font-semibold tracking-tight">{title}</p>
      {hint && <p className="max-w-[320px] text-[13px] text-fg-2">{hint}</p>}
      {action}
    </motion.div>
  );
}
