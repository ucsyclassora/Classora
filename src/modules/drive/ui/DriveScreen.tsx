/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useViewer } from '@/shared/ui/viewer';
import { DrivePanel, type DrivePanelProps } from './DrivePanel';
import { PersonalDrivePanel } from './PersonalDrivePanel';

/**
 * Everyone manages their own Drive here. The school Drive panel is added for people who may manage it
 * (the API enforces `drive.manage_connection`; hiding it is UX only). The shell comes from the layout.
 */
export function DriveScreen(
  props: DrivePanelProps & { readonly personalResult?: string | undefined },
) {
  const { personalResult, ...platform } = props;
  const manages = useViewer()?.permissions.includes('drive.manage_connection') ?? false;
  return (
    <div className="cl-stack">
      <PersonalDrivePanel result={personalResult} />
      {manages ? <DrivePanel {...platform} embedded /> : null}
    </div>
  );
}
