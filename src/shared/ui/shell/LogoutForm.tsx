/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import type { ReactNode } from 'react';
import { useLocale } from '../LocaleProvider';
import { clearNotepadBuffers } from '../notepad/buffer';

/** Sign-out button. Wipes the unsaved-notepad buffer before the server action ends the session. */
export function LogoutForm(props: { logout: (formData: FormData) => Promise<unknown> }) {
  const { t } = useLocale();
  return (
    <form
      action={async (formData: FormData) => {
        await props.logout(formData);
      }}
      onSubmit={() => clearNotepadBuffers()}
    >
      <button type="submit" className="cl-btn cl-btn--ghost">
        {t('shell.logout')}
      </button>
    </form>
  );
}

/** For server-rendered sign-out forms: any submit inside it clears the buffer (the event bubbles). */
export function ClearNotepadOnSubmit(props: { children: ReactNode }) {
  return <div onSubmit={() => clearNotepadBuffers()}>{props.children}</div>;
}
