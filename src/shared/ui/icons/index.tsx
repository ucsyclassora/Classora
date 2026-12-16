/** @jsxRuntime automatic @jsxImportSource react */
import type { ReactNode } from 'react';

/** Inline SVG icons (no icon package). Always decorative: the text label sits beside them or on the control. */
export interface IconProps {
  size?: number;
}

function Svg(props: IconProps & { children: ReactNode }) {
  const size = props.size ?? 22;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  );
}

const icon = (paths: ReactNode) =>
  function Icon(props: IconProps) {
    return <Svg {...props}>{paths}</Svg>;
  };

export const HomeIcon = icon(<path d="M3 11l9-8 9 8M5 9.5V21h5v-6h4v6h5V9.5" />);
export const BookIcon = icon(
  <path d="M4 5a2 2 0 012-2h14v15H6a2 2 0 00-2 2zM4 20a2 2 0 002 1h14" />,
);
export const ClipboardIcon = icon(<path d="M9 4h6v3H9zM9 5.5H5V21h14V5.5h-4M8 12h8M8 16h5" />);
export const NoteIcon = icon(<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h8" />);
export const FolderIcon = icon(
  <path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z" />,
);
export const ChatIcon = icon(<path d="M4 4h16v12H9l-5 4zM8 9h8M8 12h5" />);
export const CalendarIcon = icon(<path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4" />);
export const BellIcon = icon(<path d="M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4" />);
export const SchoolIcon = icon(
  <path d="M2 9l10-5 10 5-10 5zM6 11.5V17c3.5 2.5 8.5 2.5 12 0v-5.5M22 9v6" />,
);
export const ArchiveIcon = icon(<path d="M3 4h18v5H3zM5 9v12h14V9M10 13h4" />);
export const CloudIcon = icon(<path d="M7 19a5 5 0 01-.5-9.97A6 6 0 0118 10a4.5 4.5 0 01-.5 9z" />);
export const ShieldIcon = icon(<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />);
export const UserIcon = icon(
  <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-6 8-6s8 2 8 6" />,
);
export const InfoIcon = icon(<path d="M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01" />);
export const MenuIcon = icon(<path d="M4 6h16M4 12h16M4 18h16" />);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = icon(<path d="M5 12h14" />);
export const RefreshIcon = icon(<path d="M20 11a8 8 0 10-2 6M20 5v6h-6" />);
export const ChevronLeftIcon = icon(<path d="M15 6l-6 6 6 6" />);
export const ChevronRightIcon = icon(<path d="M9 6l6 6-6 6" />);
export const CheckIcon = icon(<path d="M5 12.5l4.500 4.500L19 7.500" />);
export const CheckSquareIcon = icon(<path d="M4 4h16v16H4zM8 12.500l3 3 5-6" />);
export const ListIcon = icon(
  <path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01" />,
);
export const ClockIcon = icon(<path d="M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2" />);
export const TrashIcon = icon(<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" />);
export const ExpandIcon = icon(<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />);
export const CollapseIcon = icon(<path d="M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7" />);
export const SettingsIcon = icon(<path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" />);
export const SunIcon = icon(
  <path d="M12 16a4 4 0 100-8 4 4 0 000 8zM12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800" />,
);
export const MoonIcon = icon(<path d="M20 14.500A8 8 0 019.500 4 8 8 0 1020 14.500z" />);
export const MonitorIcon = icon(<path d="M3 4h18v12H3zM8 20h8M12 16v4" />);
export const LogoutIcon = icon(<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />);

export const ChevronIcon = icon(<path d="M6 9l6 6 6-6" />);
export const PaperclipIcon = icon(
  <path d="M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.3 3.3 0 014.700 4.700L9.200 17.200a1.700 1.700 0 01-2.400-2.400L14.500 7" />,
);
export const LockIcon = icon(<path d="M6 11h12v10H6zM8.500 11V8a3.500 3.500 0 017 0v3" />);
export const GlobeIcon = icon(
  <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />,
);
export const CopyIcon = icon(<path d="M9 9h11v11H9zM5 15H4V4h11v1" />);
export const NotepadIcon = icon(<path d="M5 4h14v17H5zM9 2v4M15 2v4M8 11h8M8 15h6" />);
/** Telegram-style paper plane. */
export const TelegramIcon = icon(
  <path d="M21 4L3 11.200l5.500 2.100M21 4l-3 16-7-5M21 4L8.500 13.300V19l2.500-4" />,
);
/** Gmail-style envelope with the "M" fold. */
export const GmailIcon = icon(
  <path d="M3 19V6.500L12 13l9-6.500V19h-4v-8.300M3 6.500A1.500 1.500 0 015.400 5.300L12 10l6.600-4.700A1.500 1.500 0 0121 6.500M3 19h4v-8.300" />,
);
