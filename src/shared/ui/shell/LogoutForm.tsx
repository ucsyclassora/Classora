/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import type { ReactNode } from 'react';
import { LogoutIcon } from '../icons';
import { useLocale } from '../LocaleProvider';
import { clearNotepadBuffers } from '../notepad/buffer';

/** Sign-out button. Wipes the unsaved-notepad buffer before the server action ends the session. */
export function LogoutForm(props: { logout: (formData: FormData) => Promise<unknown> }) {
  const { t } = useLocale();
  return (
    <form
      className="cl-logoutform"
      action={async (formData: FormData) => {
        await props.logout(formData);
      }}
      onSubmit={() => clearNotepadBuffers()}
    >
      <button type="submit" className="cl-btn cl-btn--ghost">
        <LogoutIcon size={18} />
        <span>{t('shell.logout')}</span>
      </button>
    </form>
  );
}

/** For server-rendered sign-out forms: any submit inside it clears the buffer (the event bubbles). */
export function ClearNotepadOnSubmit(props: { children: ReactNode }) {
  return <div onSubmit={() => clearNotepadBuffers()}>{props.children}</div>;
}
