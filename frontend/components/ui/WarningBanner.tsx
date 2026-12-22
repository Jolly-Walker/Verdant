import { AlertIcon } from './AlertIcon';

interface WarningBannerProps {
  message: string;
  variant?: 'warning' | 'error';
}

/** A risk is a primrose line on the dark bank. A failure is a block of rowan red. */
export function WarningBanner({ message, variant = 'warning' }: WarningBannerProps) {
  const tone = variant === 'error' ? 'bg-rowan text-lichen' : 'bg-floor-bank text-primrose';
  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 rounded-xl px-4 py-3 text-[15px] font-medium leading-snug ${tone}`}
    >
      <AlertIcon kind={variant} />
      <span>{message}</span>
    </div>
  );
}
