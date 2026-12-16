import { describe, expect, it } from 'vitest';
import { isPrivateFile } from './attachments/types';
import { effectiveSharing } from './uploadOptions';

const response = {
  options: [
    {
      sharing: 'only_me' as const,
      storageTarget: 'personal_drive' as const,
      enabled: false,
      disabledReason: 'DRIVE_NOT_CONNECTED' as const,
    },
    {
      sharing: 'class' as const,
      storageTarget: 'owner_drive' as const,
      enabled: true,
      disabledReason: null,
    },
  ],
  defaultSharing: 'class' as const,
};

describe('upload privacy rules', () => {
  it('never swaps a choice the person made for another one', () => {
    expect(effectiveSharing(response, 'only_me', undefined)).toBeNull();
  });
  it('selects nothing when the target only allows a disabled option', () => {
    expect(effectiveSharing(response, null, ['only_me'])).toBeNull();
    expect(effectiveSharing(response, null, undefined)).toBe('class');
  });
  it('treats personal Drive files as private', () => {
    expect(isPrivateFile({ visibility: 'class', storageTarget: 'personal_drive' })).toBe(true);
    expect(isPrivateFile({ visibility: 'private', storageTarget: 'owner_drive' })).toBe(true);
    expect(isPrivateFile({ visibility: 'class', storageTarget: 'owner_drive' })).toBe(false);
  });
});
