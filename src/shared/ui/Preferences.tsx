/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { ThemePreference } from '@/shared/contracts';
import { MonitorIcon, MoonIcon, SunIcon } from './icons';
import { useLocale } from './LocaleProvider';
import { useTheme } from './ThemeProvider';

export interface ChoiceOption<V extends string> {
  value: V;
  /** Accessible name and tooltip. Also the visible text unless `icon` is given with `iconOnly`. */
  text: string;
  icon?: ReactNode;
}

/**
 * Small segmented control (radio group) with a sliding thumb. It replaces the browser's native <select>, which
 * cannot follow the app's theme. Keyboard: arrows move and select, Home/End jump, Tab leaves the group.
 */
export function Choice<V extends string>(props: {
  label: string;
  value: V;
  options: readonly ChoiceOption<V>[];
  onChange: (next: V) => void;
  iconOnly?: boolean;
}) {
  const { label, value, options, onChange, iconOnly = false } = props;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  const move = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const last = options.length - 1;
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    const target = options[next];
    if (target === undefined) return;
    onChange(target.value);
    refs.current[next]?.focus();
  };

  return (
    <div
      className={`cl-choice${iconOnly ? ' cl-choice--icons' : ''}`}
      role="radiogroup"
      aria-label={label}
      style={{ '--n': options.length, '--i': index } as CSSProperties}
    >
      <span className="cl-choice__thumb" aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={iconOnly ? o.text : undefined}
          title={o.text}
          tabIndex={o.value === value ? 0 : -1}
          className="cl-choice__opt"
          onClick={() => onChange(o.value)}
          onKeyDown={move}
        >
          {o.icon}
          {iconOnly ? null : <span>{o.text}</span>}
        </button>
      ))}
    </div>
  );
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Language and theme pickers, built from the same control so they match the rest of the shell. */
export function Preferences() {
  const { locale, setLocale, t } = useLocale();
  const { preference, setPreference } = useTheme();
  const themeIcon = (p: ThemePreference): ReactNode =>
    p === 'light' ? (
      <SunIcon size={18} />
    ) : p === 'dark' ? (
      <MoonIcon size={18} />
    ) : (
      <MonitorIcon size={18} />
    );
  return (
    <div className="cl-prefs">
      <Choice
        label={t('topbar.language')}
        value={locale}
        onChange={setLocale}
        options={[
          { value: 'en', text: t('locale.en') },
          { value: 'my', text: t('locale.my') },
        ]}
      />
      <Choice
        label={t('topbar.theme')}
        value={preference}
        onChange={setPreference}
        iconOnly
        options={THEMES.map((p) => ({ value: p, text: t(`theme.${p}`), icon: themeIcon(p) }))}
      />
    </div>
  );
}
