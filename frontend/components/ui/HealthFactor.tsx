import { AlertIcon } from './AlertIcon';

const LIQUIDATED_AT = 1;
const FULL_METER_AT = 3;

export const DANGER_BELOW = 1.2;
export const CAUTION_BELOW = 2;

function zoneOf(value: number) {
  if (value < DANGER_BELOW) return 'danger';
  return value < CAUTION_BELOW ? 'caution' : 'healthy';
}

function read(value: number) {
  const hasDebt = Number.isFinite(value);
  const reading = hasDebt ? Math.max(value, 0) : FULL_METER_AT;
  return { text: hasDebt ? reading.toFixed(2) : '∞', reading, zone: zoneOf(reading) };
}

interface HealthMeterProps {
  value: number;
  className?: string;
}

export function HealthMeter({ value, className = 'h-4' }: HealthMeterProps) {
  const { text, reading, zone } = read(value);
  const filled = (reading - LIQUIDATED_AT) / (FULL_METER_AT - LIQUIDATED_AT);

  return (
    // biome-ignore lint/a11y/useSemanticElements: browsers do not let a native <meter> be styled alike
    <div
      role="meter"
      aria-label={`Health factor ${text}, ${zone}`}
      aria-valuemin={0}
      aria-valuemax={FULL_METER_AT}
      aria-valuenow={Number(Math.min(reading, FULL_METER_AT).toFixed(2))}
      className={`trough min-w-0 ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out ${zone === 'healthy' ? 'bg-lichen' : 'bg-primrose'}`}
        style={{ width: `${Math.min(1, Math.max(0, filled)) * 100}%` }}
      />
    </div>
  );
}

export function HealthFactor({ value }: { value: number }) {
  const { text, zone } = read(value);
  return (
    <div className="flex items-center gap-2.5">
      <HealthMeter value={value} className="h-3 w-24" />
      <p
        className={`flex items-center gap-1 text-base font-bold ${zone === 'healthy' ? '' : 'text-primrose'}`}
      >
        {zone === 'danger' && <AlertIcon kind="warning" className="h-4 w-4" />}
        {text}
      </p>
    </div>
  );
}
