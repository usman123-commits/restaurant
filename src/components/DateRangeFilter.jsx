import { useState, useEffect } from 'react';
import { Calendar, ChevronDown, RotateCw } from 'lucide-react';

export const REVENUE_PERIODS = [
  { value: '7d', label: '7 Days', days: 6 },
  { value: '30d', label: '30 Days', days: 29 },
  { value: '6m', label: '6 Months', months: 6 },
  { value: '1y', label: '1 Year', years: 1 },
  { value: '4y', label: '4 Years', years: 4 },
  { value: 'custom', label: 'Custom Days' },
];

export function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftDateStr(dateStr, periodValue, direction, customDaysCount = 14) {
  const p = REVENUE_PERIODS.find((x) => x.value === periodValue) || REVENUE_PERIODS[0];
  const [y, m, d] = String(dateStr || getTodayStr()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (periodValue === 'custom') {
    const n = Math.max(1, Math.min(3650, parseInt(customDaysCount, 10) || 1));
    dt.setDate(dt.getDate() + direction * (n - 1));
  } else if (p.days != null) dt.setDate(dt.getDate() + direction * p.days);
  else if (p.months != null) dt.setMonth(dt.getMonth() + direction * p.months);
  else if (p.years != null) dt.setFullYear(dt.getFullYear() + direction * p.years);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function spanDaysBetween(fromStr, toStr) {
  if (!fromStr || !toStr) return 30;
  const a = new Date(fromStr);
  const b = new Date(toStr);
  if (isNaN(a) || isNaN(b)) return 30;
  return Math.max(1, Math.round((b - a) / (24 * 60 * 60 * 1000)) + 1);
}

/**
 * Holds a card's own { period, customDays, from, to } state.
 * Automatically resets to `globalRange` whenever the top global filter changes,
 * while letting the user override the card individually.
 */
export function useSyncedRange(globalRange) {
  const [state, setState] = useState(() => ({
    period: globalRange.period,
    customDays: globalRange.customDays,
    from: globalRange.from,
    to: globalRange.to,
  }));
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    setState({
      period: globalRange.period,
      customDays: globalRange.customDays,
      from: globalRange.from,
      to: globalRange.to,
    });
  }, [globalRange.period, globalRange.customDays, globalRange.from, globalRange.to, globalRange.version]);

  const setPeriod = (nextPeriod) => {
    setState((prev) => ({
      ...prev,
      period: nextPeriod,
      from: shiftDateStr(prev.to, nextPeriod, -1, prev.customDays),
    }));
  };

  const setCustomDays = (val) => {
    const n = parseInt(val, 10);
    setState((prev) => ({
      ...prev,
      customDays: val,
      from: n > 0 ? shiftDateStr(prev.to, 'custom', -1, n) : prev.from,
    }));
  };

  const setFrom = (nextFrom) => {
    if (!nextFrom) return;
    setState((prev) => ({
      ...prev,
      from: nextFrom,
      to: shiftDateStr(nextFrom, prev.period, 1, prev.customDays),
    }));
  };

  const setTo = (nextTo) => {
    if (!nextTo) return;
    setState((prev) => ({
      ...prev,
      to: nextTo,
      from: shiftDateStr(nextTo, prev.period, -1, prev.customDays),
    }));
  };

  const triggerRefresh = (onRefresh) => {
    const today = getTodayStr();
    setState((prev) => ({
      ...prev,
      to: today,
      from: shiftDateStr(today, prev.period, -1, prev.customDays),
    }));
    setSpinning(true);
    setTimeout(() => setSpinning(false), 600);
    onRefresh?.();
  };

  const isOverridden =
    state.from !== globalRange.from ||
    state.to !== globalRange.to ||
    state.period !== globalRange.period;

  return {
    ...state,
    spinning,
    isOverridden,
    setPeriod,
    setCustomDays,
    setFrom,
    setTo,
    triggerRefresh,
  };
}

export default function DateRangeFilter({
  period,
  customDays,
  from,
  to,
  onPeriodChange,
  onCustomDaysChange,
  onFromChange,
  onToChange,
  onRefresh,
  spinning = false,
  loading = false,
  compact = false,
}) {
  const padY = compact ? 'py-1' : 'py-1.5';
  const selectPadY = compact ? 'py-1.5' : 'py-2';

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {/* Custom Days box placed on the LEFT so the dropdown and date pickers never shift */}
      {period === 'custom' && (
        <label className={`flex items-center gap-1 bg-white border border-gray-200 rounded-xl px-2.5 ${padY} text-xs shadow-2xs`}>
          <input
            type="number"
            min="1"
            max="3650"
            value={customDays}
            onChange={(e) => onCustomDaysChange(e.target.value)}
            aria-label="Number of days"
            className="w-12 font-semibold text-gray-800 bg-transparent focus:outline-none text-center"
          />
          <span className="text-gray-400 font-medium">days</span>
        </label>
      )}

      {/* Period Dropdown */}
      <div className="relative">
        <select
          value={period}
          onChange={(e) => onPeriodChange(e.target.value)}
          aria-label="Time period"
          className={`appearance-none bg-white hover:bg-gray-50 border border-gray-200 rounded-xl pl-3 pr-8 ${selectPadY} text-xs font-semibold text-gray-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer transition-colors`}
        >
          {REVENUE_PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
      </div>

      {/* Auto-synced From / To Date Pickers */}
      <div className={`flex flex-wrap items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-2.5 ${padY} shadow-2xs`}>
        <Calendar size={13} className="text-gray-400 shrink-0" />
        <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
          <span>From</span>
          <input
            type="date"
            value={from}
            onChange={(e) => onFromChange(e.target.value)}
            className="text-xs font-medium text-gray-700 bg-transparent focus:outline-none cursor-pointer"
          />
        </label>
        <span className="text-gray-300 text-xs">–</span>
        <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
          <span>To</span>
          <input
            type="date"
            value={to}
            onChange={(e) => onToChange(e.target.value)}
            className="text-xs font-medium text-gray-700 bg-transparent focus:outline-none cursor-pointer"
          />
        </label>
      </div>

      {/* Refresh button: resets "To" to today and spins */}
      <button
        type="button"
        onClick={onRefresh}
        title="Refresh and set To date to today"
        aria-label="Refresh and set To date to today"
        className={`${compact ? 'p-1.5' : 'p-2'} rounded-xl bg-white hover:bg-gray-50 active:scale-95 border border-gray-200 text-gray-600 hover:text-brand-600 shadow-2xs transition-all`}
      >
        <RotateCw size={compact ? 14 : 15} className={(spinning || loading) ? 'animate-spin text-brand-600' : ''} />
      </button>
    </div>
  );
}
