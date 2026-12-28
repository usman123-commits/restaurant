import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer
} from 'recharts';
import {
  ShoppingBag, Banknote, TrendingUp, Target,
  ChevronRight, ChevronDown, Calendar, ArrowRight, UtensilsCrossed
} from 'lucide-react';
import {
  useInsights, DemoBanner, PeriodTiles, Tile, Segmented, RANGES, SpendsChart, MostSpends, AreasTable, CustomerLists,
} from '../components/BusinessSections';
import { useStaleData } from '../hooks/useStaleData';

import {
  DashboardSkeleton, TileSkeleton, ChartCardSkeleton, ListCardSkeleton, TableCardSkeleton,
} from '../components/Skeleton';
function fmt(n) {
  return Number(n || 0).toLocaleString('en-PK');
}

function formatDayName(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return isNaN(d) ? dateStr : d.toLocaleDateString('en-US', { weekday: 'short' });
}

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return isNaN(d) ? dateStr : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatMonthYear(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return isNaN(d) ? dateStr : d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

const REVENUE_PERIODS = [
  { value: '7d', label: '7 Days', days: 6 },
  { value: '30d', label: '30 Days', days: 29 },
  { value: '6m', label: '6 Months', months: 6 },
  { value: '1y', label: '1 Year', years: 1 },
  { value: '4y', label: '4 Years', years: 4 },
];

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftDateStr(dateStr, periodValue, direction) {
  const p = REVENUE_PERIODS.find((x) => x.value === periodValue) || REVENUE_PERIODS[0];
  const [y, m, d] = String(dateStr || getTodayStr()).split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (p.days != null) dt.setDate(dt.getDate() + direction * p.days);
  else if (p.months != null) dt.setMonth(dt.getMonth() + direction * p.months);
  else if (p.years != null) dt.setFullYear(dt.getFullYear() + direction * p.years);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function CustomTooltip({ active, payload, label, prefix = '', suffix = '' }) {
  if (!active || !payload?.length) return null;
  const itemData = payload[0]?.payload || {};
  const formattedDate = itemData.bucket === 'month' && itemData.label
    ? itemData.label
    : itemData.date
      ? new Date(itemData.date).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })
      : label;

  return (
    <div className="bg-gray-900 text-white text-xs rounded-xl px-3.5 py-2.5 shadow-xl border border-gray-800">
      <p className="text-gray-400 font-medium mb-1">{formattedDate}</p>
      {payload.map((p, i) => (
        <p key={i} className="font-bold text-sm text-brand-400">
          {prefix}{fmt(p.value)}{suffix}
        </p>
      ))}
      {itemData.count != null && (
        <p className="text-[11px] text-gray-400 mt-0.5">
          {itemData.count} order{itemData.count !== 1 ? 's' : ''}
        </p>
      )}
    </div>
  );
}

export default function Dashboard() {
  const [revenuePeriod, setRevenuePeriod] = useState('7d');
  const [revenueTo, setRevenueTo] = useState(getTodayStr);
  const [revenueFrom, setRevenueFrom] = useState(() => shiftDateStr(getTodayStr(), '7d', -1));

  const handlePeriodChange = (nextPeriod) => {
    setRevenuePeriod(nextPeriod);
    setRevenueFrom(shiftDateStr(revenueTo, nextPeriod, -1));
  };

  const handleFromChange = (nextFrom) => {
    if (!nextFrom) return;
    setRevenueFrom(nextFrom);
    setRevenueTo(shiftDateStr(nextFrom, revenuePeriod, 1));
  };

  const handleToChange = (nextTo) => {
    if (!nextTo) return;
    setRevenueTo(nextTo);
    setRevenueFrom(shiftDateStr(nextTo, revenuePeriod, -1));
  };

  const analyticsUrl = `/api/analytics?from=${encodeURIComponent(revenueFrom)}&to=${encodeURIComponent(revenueTo)}`;
  const { data, revalidating, isPlaceholder: analyticsLoading, failed, revalidate } = useStaleData(analyticsUrl);
  // spends, delivery areas and customers for the chosen period (7 / 30 / 90 days)
  const [days, setDays] = useState('30');
  const ins = useInsights(days);

  // Only block render if we have absolutely no data yet (very first ever load)
  if (!data && revalidating) {
    return <DashboardSkeleton />;
  }

  if (!data) {
    return (
      <div className="text-center py-20 text-gray-400">
        <TrendingUp size={48} className="mx-auto mb-3 opacity-40" />
        <p>Unable to load analytics</p>
        <p className="text-xs mt-1">The server didn't answer. Check the connection and try again.</p>
        <button type="button" onClick={() => { revalidate(); ins.revalidate(); }}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-500 text-white text-sm font-semibold hover:bg-brand-600">
          Retry
        </button>
      </div>
    );
  }

  const {
    todayOrders = 0,
    todayRevenue = 0,
    totalOrders = 0,
    totalRevenue = 0,
    avgOrderValue = 0,
    conversionRate,
    ordersByDay = [],
    revenueSeries,
    revenueBucket = 'day',
    topItems = [],
    ordersByHour = [],
  } = data;

  const activeSeries = Array.isArray(revenueSeries) && revenueSeries.length > 0 ? revenueSeries : ordersByDay;
  const revenueData = activeSeries.map((d) => ({
    ...d,
    day: d.day || formatDayName(d.date),
    shortDate: d.shortDate || (revenueBucket === 'month' ? formatMonthYear(d.date) : formatShortDate(d.date)),
  }));
  const activePeriodLabel = REVENUE_PERIODS.find((p) => p.value === revenuePeriod)?.label || '7 Days';

  // Max count for all 24 hours opacity calculations
  const maxHourCount = Math.max(...ordersByHour.map((h) => h.count || 0), 1);
  const busiestHour = ordersByHour.findIndex((h) => (h.count || 0) === maxHourCount);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pl-12 lg:pl-0">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            Analytics Overview
            {(revalidating || ins.isPlaceholder) && (
              <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Refreshing..." />
            )}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Spends, areas and customers: last {days} days, compared with the {days} days before
          </p>
        </div>
        <Segmented options={RANGES} value={days} onChange={setDays} />
      </div>

      {(failed || ins.failed) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-100 px-4 py-2.5 text-sm text-red-800">
          <span>Couldn't refresh from the server -- showing the last saved numbers.</span>
          <button type="button" onClick={() => { revalidate(); ins.revalidate(); }} className="font-semibold underline">Retry</button>
        </div>
      )}

      <DemoBanner demo={ins.data?.demo} />

      {/* All stat cards together: today, then the chosen period */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Tile label="Today's Orders" value={fmt(todayOrders)} icon={ShoppingBag} tone="brand" />
        <Tile label="Today's Revenue" value={`Rs. ${fmt(todayRevenue)}`} icon={Banknote} tone="green" />
        <Tile label="Total Orders" value={fmt(totalOrders)} icon={TrendingUp} tone="blue" foot="All time" />
        <Tile label="Total Revenue" value={`Rs. ${fmt(Math.round(ins.data?.totals?.revenue ?? totalRevenue))}`} icon={Banknote} tone="green" foot="All time" />
        <Tile label="Avg Order Value" value={`Rs. ${fmt(avgOrderValue)}`} icon={Target} tone="purple"
          foot={conversionRate != null ? `Conversion: ${(conversionRate * 100).toFixed(1)}%` : undefined} />
        {ins.data
          ? <PeriodTiles data={ins.data} />
          : [0, 1, 2, 3, 4, 5].map((i) => <TileSkeleton key={i} />)}
      </div>

      {/* Revenue Chart Card (Full Width) */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              Revenue Trends
              {analyticsLoading && (
                <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Updating chart..." />
              )}
            </h3>
            <p className="text-xs text-gray-400 font-medium mt-0.5">
              {activePeriodLabel} · {revenueBucket === 'month' ? 'Monthly breakdown' : 'Daily breakdown'} ({revenueFrom} to {revenueTo})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Period Dropdown */}
            <div className="relative">
              <select
                value={revenuePeriod}
                onChange={(e) => handlePeriodChange(e.target.value)}
                aria-label="Revenue trend time period"
                className="appearance-none bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl pl-3.5 pr-9 py-2 text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer transition-colors"
              >
                {REVENUE_PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>

            {/* Auto-synced From / To Date Pickers */}
            <div className="flex flex-wrap items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
              <Calendar size={13} className="text-gray-400 shrink-0" />
              <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
                <span>From</span>
                <input
                  type="date"
                  value={revenueFrom}
                  onChange={(e) => handleFromChange(e.target.value)}
                  className="text-xs font-medium text-gray-700 bg-transparent focus:outline-none cursor-pointer"
                />
              </label>
              <span className="text-gray-300 text-xs">–</span>
              <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
                <span>To</span>
                <input
                  type="date"
                  value={revenueTo}
                  onChange={(e) => handleToChange(e.target.value)}
                  className="text-xs font-medium text-gray-700 bg-transparent focus:outline-none cursor-pointer"
                />
              </label>
            </div>

            <Link
              to="/orders"
              className="text-xs sm:text-sm font-semibold text-brand-500 hover:text-brand-600 flex items-center gap-0.5 ml-1 transition-colors"
            >
              <span>View Details</span>
              <ChevronRight size={16} />
            </Link>
          </div>
        </div>

        {revenueData.length > 0 ? (
          <div className={`w-full h-72 sm:h-80 transition-opacity duration-150 ${analyticsLoading ? 'opacity-60' : ''}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                key={`${revenuePeriod}-${revenueFrom}-${revenueTo}`}
                data={revenueData}
                margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ed7a0e" stopOpacity={0.45} />
                    <stop offset="60%" stopColor="#ed7a0e" stopOpacity={0.10} />
                    <stop offset="100%" stopColor="#ed7a0e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(val) =>
                    revenueBucket === 'month'
                      ? formatMonthYear(val)
                      : (revenuePeriod === '7d' ? formatDayName(val) : formatShortDate(val))
                  }
                  interval={revenueData.length <= 10 ? 0 : Math.max(0, Math.floor(revenueData.length / 8) - 1)}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#6b7280', fontSize: 12, fontWeight: 500 }}
                  dy={8}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: '#9ca3af', fontSize: 12 }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
                />
                <Tooltip content={<CustomTooltip prefix="Rs. " />} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#ed7a0e"
                  strokeWidth={3.5}
                  fill="url(#revGrad)"
                  activeDot={{ r: 6, fill: '#ed7a0e', stroke: '#fff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-gray-400 text-center py-20">No revenue data available</p>
        )}
      </div>

      {/* Spends graph */}
      {ins.data ? <SpendsChart key={days} series={ins.data.spendSeries} days={days} /> : <ChartCardSkeleton title="Spends" />}

        {/* Orders by Hour of Day Card (All 24 Hours) */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Orders by Hour</h3>
                <p className="text-xs text-gray-400 font-medium mt-0.5">
                  All 24 hours (12 AM - 11 PM)
                  {busiestHour >= 0 && ordersByHour[busiestHour]?.count > 0 && ` · busiest: ${ordersByHour[busiestHour].label} (${ordersByHour[busiestHour].count} orders)`}
                </p>
              </div>
            </div>

            {ordersByHour.length > 0 ? (
              <div className="w-full h-64 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={ordersByHour} margin={{ top: 30, right: 16, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="hourGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ed7a0e" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#ed7a0e" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      interval={2}
                      tick={{ fill: '#6b7280', fontSize: 12, fontWeight: 500 }}
                      dy={8}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                      tick={{ fill: '#9ca3af', fontSize: 12 }}
                    />
                    <Tooltip content={<CustomTooltip suffix=" orders" />} />
                    <Area
                      type="monotone"
                      dataKey="count"
                      stroke="#ed7a0e"
                      strokeWidth={2.5}
                      fill="url(#hourGrad)"
                      activeDot={{ r: 5, fill: '#ed7a0e', stroke: '#fff', strokeWidth: 2 }}
                      dot={({ cx, cy, index }) =>
                        index === busiestHour && maxHourCount > 0 ? (
                          <g key={index}>
                            <circle cx={cx} cy={cy} r={5} fill="#ed7a0e" stroke="#fff" strokeWidth={2} />
                            <text x={cx} y={cy - 12} textAnchor="middle" fontSize={11} fontWeight={600} fill="#b8480a">busiest</text>
                          </g>
                        ) : <g key={index} />
                      }
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-gray-400 text-center py-16">No hourly data available</p>
            )}
          </div>
        </div>

      {/* Lists: Top Menu Items next to Most spends */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Menu Items List */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Top Menu Items</h3>
                <p className="text-xs text-gray-400 font-medium mt-0.5">Most ordered dishes</p>
              </div>
            </div>

            {topItems.length > 0 ? (
              <div className="divide-y divide-gray-50">
                {topItems.map((item, idx) => (
                  <div
                    key={item.name || idx}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group hover:bg-gray-50/60 -mx-2 px-2 rounded-xl transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Food icon badge */}
                      <div className="w-10 h-10 rounded-xl bg-orange-50 text-brand-600 border border-orange-100/70 flex items-center justify-center shrink-0 font-bold text-sm shadow-2xs">
                        <UtensilsCrossed size={17} />
                      </div>

                      {/* Title & Price */}
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-gray-900 truncate leading-snug group-hover:text-brand-600 transition-colors">
                          {item.name}
                        </p>
                        <p className="text-xs text-gray-500 font-medium mt-0.5">
                          {item.price ? `Rs. ${fmt(item.price)}` : item.category || 'Special'}
                        </p>
                      </div>
                    </div>

                    {/* Sales Count */}
                    <div className="text-right shrink-0">
                      <p className="font-extrabold text-sm text-gray-900 tracking-tight">
                        {fmt(item.count)}
                      </p>
                      <p className="text-[11px] text-gray-400 font-medium">sales</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-16 text-gray-400">
                <UtensilsCrossed size={40} className="mx-auto mb-2 opacity-30" />
                <p className="text-sm font-medium">No sales recorded yet</p>
              </div>
            )}
          </div>

          {/* View Full Menu CTA */}
          <div className="pt-4 mt-3 border-t border-gray-100">
            <Link
              to="/menu"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gray-200 text-gray-700 text-sm font-semibold hover:bg-gray-50 hover:text-gray-900 hover:border-gray-300 transition-all shadow-2xs"
            >
              <span>View Full Menu</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        {ins.data
          ? <MostSpends categories={ins.data.spendCategories} total={ins.data.money.totals.spends} />
          : <ListCardSkeleton title="Most spends" />}
      </div>

      {ins.data ? (
        <>
          <AreasTable areas={ins.data.areas} />
          <CustomerLists c={ins.data.customers} />
        </>
      ) : ins.failed ? null : !ins.error && (
        <>
          <TableCardSkeleton title="Delivery areas" />
          <div className="grid gap-4 lg:grid-cols-2">
            <ListCardSkeleton title="Top customers" avatar="rounded-full" />
            <ListCardSkeleton title="Haven't ordered for 30+ days" avatar="rounded-full" />
          </div>
        </>
      )}
      {ins.error && <p className="text-sm text-red-600">{ins.error}</p>}
    </div>
  );
}
