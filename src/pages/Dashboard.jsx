import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer
} from 'recharts';
import {
  ShoppingBag, Banknote, TrendingUp, Target,
  ChevronRight, ArrowRight, UtensilsCrossed
} from 'lucide-react';
import {
  useInsights, DemoBanner, PeriodTiles, Tile, SpendsChart, MostSpends, AreasTable, CustomerLists,
} from '../components/BusinessSections';
import DateRangeFilter, {
  REVENUE_PERIODS, getTodayStr, shiftDateStr, spanDaysBetween, useSyncedRange,
} from '../components/DateRangeFilter';
import CustomerFilter from '../components/CustomerFilter';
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

const analyticsUrlFor = (from, to, phone) => {
  const qs = new URLSearchParams({ from, to });
  if (phone) qs.set('phone', phone);
  return `/api/analytics?${qs.toString()}`;
};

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
  const [globalRange, setGlobalRange] = useState(() => {
    const today = getTodayStr();
    return {
      period: '30d',
      customDays: '14',
      to: today,
      from: shiftDateStr(today, '30d', -1),
      version: 0,
    };
  });
  const [globalSpinning, setGlobalSpinning] = useState(false);

  const handlePeriodChange = (nextPeriod) => {
    setGlobalRange((prev) => ({
      ...prev,
      period: nextPeriod,
      from: shiftDateStr(prev.to, nextPeriod, -1, prev.customDays),
      version: prev.version + 1,
    }));
  };

  const handleCustomDaysChange = (val) => {
    const n = parseInt(val, 10);
    setGlobalRange((prev) => ({
      ...prev,
      customDays: val,
      from: n > 0 ? shiftDateStr(prev.to, 'custom', -1, n) : prev.from,
      version: prev.version + 1,
    }));
  };

  const handleFromChange = (nextFrom) => {
    if (!nextFrom) return;
    setGlobalRange((prev) => ({
      ...prev,
      from: nextFrom,
      to: shiftDateStr(nextFrom, prev.period, 1, prev.customDays),
      version: prev.version + 1,
    }));
  };

  const handleToChange = (nextTo) => {
    if (!nextTo) return;
    setGlobalRange((prev) => ({
      ...prev,
      to: nextTo,
      from: shiftDateStr(nextTo, prev.period, -1, prev.customDays),
      version: prev.version + 1,
    }));
  };

  const { data, revalidating, isPlaceholder: analyticsLoading, failed, revalidate } = useStaleData(
    analyticsUrlFor(globalRange.from, globalRange.to)
  );
  const ins = useInsights(globalRange.from, globalRange.to);

  const handleRefreshToToday = () => {
    const today = getTodayStr();
    setGlobalRange((prev) => ({
      ...prev,
      to: today,
      from: shiftDateStr(today, prev.period, -1, prev.customDays),
      version: prev.version + 1,
    }));
    setGlobalSpinning(true);
    setTimeout(() => setGlobalSpinning(false), 600);
    revalidate();
    ins.revalidate();
  };

  // Independent per-card filters (each syncs to globalRange whenever globalRange updates)
  const revFilter = useSyncedRange(globalRange);
  const [revCustomer, setRevCustomer] = useState(null);
  const revHasOverride = revFilter.isOverridden || Boolean(revCustomer);
  const revOverride = useStaleData(
    revHasOverride ? analyticsUrlFor(revFilter.from, revFilter.to, revCustomer?.phone) : null
  );

  const spendsFilter = useSyncedRange(globalRange);
  const spendsOverride = useInsights(spendsFilter.from, spendsFilter.to, spendsFilter.isOverridden);

  const hourFilter = useSyncedRange(globalRange);
  const [hourCustomer, setHourCustomer] = useState(null);
  const hourHasOverride = hourFilter.isOverridden || Boolean(hourCustomer);
  const hourOverride = useStaleData(
    hourHasOverride ? analyticsUrlFor(hourFilter.from, hourFilter.to, hourCustomer?.phone) : null
  );

  const itemsFilter = useSyncedRange(globalRange);
  const itemsOverride = useStaleData(itemsFilter.isOverridden ? analyticsUrlFor(itemsFilter.from, itemsFilter.to) : null);

  const mostSpendsFilter = useSyncedRange(globalRange);
  const mostSpendsOverride = useInsights(mostSpendsFilter.from, mostSpendsFilter.to, mostSpendsFilter.isOverridden);

  const areasFilter = useSyncedRange(globalRange);
  const areasOverride = useInsights(areasFilter.from, areasFilter.to, areasFilter.isOverridden);

  const topCustFilter = useSyncedRange(globalRange);
  const topCustOverride = useInsights(topCustFilter.from, topCustFilter.to, topCustFilter.isOverridden);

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
  } = data;

  const revSource = (revHasOverride ? revOverride.data : null) || data;
  const revBucket = revSource.revenueBucket || 'day';
  const rawRevSeries = Array.isArray(revSource.revenueSeries) && revSource.revenueSeries.length > 0
    ? revSource.revenueSeries
    : (revSource.ordersByDay || []);
  const revenueData = rawRevSeries.map((d) => ({
    ...d,
    day: d.day || formatDayName(d.date),
    shortDate: d.shortDate || (revBucket === 'month' ? formatMonthYear(d.date) : formatShortDate(d.date)),
  }));
  const revPeriodLabel = revFilter.period === 'custom'
    ? `${Math.max(1, parseInt(revFilter.customDays, 10) || 1)} Days`
    : (REVENUE_PERIODS.find((p) => p.value === revFilter.period)?.label || '30 Days');
  const revenueGraphTotal = revenueData.reduce((s, d) => s + (Number(d.revenue) || 0), 0);

  const globalPeriodLabel = globalRange.period === 'custom'
    ? `${Math.max(1, parseInt(globalRange.customDays, 10) || 1)} Days`
    : (REVENUE_PERIODS.find((p) => p.value === globalRange.period)?.label || '30 Days');

  const hourSource = (hourHasOverride ? hourOverride.data : null) || data;
  const ordersByHour = hourSource.ordersByHour || [];
  const maxHourCount = Math.max(...ordersByHour.map((h) => h.count || 0), 1);
  const busiestHour = ordersByHour.findIndex((h) => (h.count || 0) === maxHourCount);

  const itemsSource = (itemsFilter.isOverridden ? itemsOverride.data : null) || data;
  const topItems = itemsSource.topItems || [];

  const spendsData = (spendsFilter.isOverridden ? spendsOverride.data : null) || ins.data;
  const mostSpendsData = (mostSpendsFilter.isOverridden ? mostSpendsOverride.data : null) || ins.data;
  const areasData = (areasFilter.isOverridden ? areasOverride.data : null) || ins.data;
  const topCustData = (topCustFilter.isOverridden ? topCustOverride.data : null) || ins.data;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pl-12 lg:pl-0">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            Analytics Overview
            {(revalidating || analyticsLoading || ins.isPlaceholder) && (
              <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Refreshing..." />
            )}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Charts, areas and customers: {globalRange.from} to {globalRange.to} ({globalPeriodLabel})
          </p>
        </div>

        <DateRangeFilter
          period={globalRange.period}
          customDays={globalRange.customDays}
          from={globalRange.from}
          to={globalRange.to}
          onPeriodChange={handlePeriodChange}
          onCustomDaysChange={handleCustomDaysChange}
          onFromChange={handleFromChange}
          onToChange={handleToChange}
          onRefresh={handleRefreshToToday}
          spinning={globalSpinning}
          loading={analyticsLoading || ins.isPlaceholder}
        />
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
              {(analyticsLoading || revOverride.isPlaceholder) && (
                <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Updating chart..." />
              )}
            </h3>
            <p className="text-xs text-gray-400 font-medium mt-0.5">
              {revPeriodLabel} · {revBucket === 'month' ? 'Monthly breakdown' : 'Daily breakdown'} ({revFilter.from} to {revFilter.to})
            </p>
          </div>

          <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
            <CustomerFilter value={revCustomer} onChange={setRevCustomer} />
            <DateRangeFilter
              compact
              period={revFilter.period}
              customDays={revFilter.customDays}
              from={revFilter.from}
              to={revFilter.to}
              onPeriodChange={revFilter.setPeriod}
              onCustomDaysChange={revFilter.setCustomDays}
              onFromChange={revFilter.setFrom}
              onToChange={revFilter.setTo}
              onRefresh={() => revFilter.triggerRefresh(revHasOverride ? revOverride.revalidate : revalidate)}
              spinning={revFilter.spinning}
              loading={revHasOverride && revOverride.isPlaceholder}
            />

            <div className="px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-100 text-xs font-semibold text-brand-700 tabular-nums">
              Total: Rs. {fmt(Math.round(revenueGraphTotal))}
            </div>

            <Link
              to="/orders"
              className="text-xs sm:text-sm font-semibold text-brand-500 hover:text-brand-600 flex items-center gap-0.5 transition-colors"
            >
              <span>View Details</span>
              <ChevronRight size={16} />
            </Link>
          </div>
        </div>

        {revenueData.length > 0 ? (
          <div className={`w-full h-72 sm:h-80 transition-opacity duration-150 ${(analyticsLoading || revOverride.isPlaceholder) ? 'opacity-60' : ''}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                key={`${revFilter.period}-${revFilter.from}-${revFilter.to}`}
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
                    revBucket === 'month'
                      ? formatMonthYear(val)
                      : (revFilter.period === '7d' ? formatDayName(val) : formatShortDate(val))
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
      {spendsData ? (
        <SpendsChart
          key={`${spendsFilter.from}-${spendsFilter.to}`}
          series={spendsData.spendSeries}
          days={spanDaysBetween(spendsFilter.from, spendsFilter.to)}
          fromDate={spendsFilter.from}
          toDate={spendsFilter.to}
          filterBar={
            <DateRangeFilter
              compact
              period={spendsFilter.period}
              customDays={spendsFilter.customDays}
              from={spendsFilter.from}
              to={spendsFilter.to}
              onPeriodChange={spendsFilter.setPeriod}
              onCustomDaysChange={spendsFilter.setCustomDays}
              onFromChange={spendsFilter.setFrom}
              onToChange={spendsFilter.setTo}
              onRefresh={() => spendsFilter.triggerRefresh(spendsFilter.isOverridden ? spendsOverride.revalidate : ins.revalidate)}
              spinning={spendsFilter.spinning}
              loading={spendsFilter.isOverridden && spendsOverride.isPlaceholder}
            />
          }
        />
      ) : <ChartCardSkeleton title="Spends" />}

        {/* Orders by Hour of Day Card (All 24 Hours) */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Orders by Hour</h3>
                <p className="text-xs text-gray-400 font-medium mt-0.5">
                  All 24 hours (12 AM - 11 PM)
                  {busiestHour >= 0 && ordersByHour[busiestHour]?.count > 0 && ` · busiest: ${ordersByHour[busiestHour].label} (${ordersByHour[busiestHour].count} orders)`}
                </p>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
                <CustomerFilter value={hourCustomer} onChange={setHourCustomer} />
                <DateRangeFilter
                  compact
                  period={hourFilter.period}
                  customDays={hourFilter.customDays}
                  from={hourFilter.from}
                  to={hourFilter.to}
                  onPeriodChange={hourFilter.setPeriod}
                  onCustomDaysChange={hourFilter.setCustomDays}
                  onFromChange={hourFilter.setFrom}
                  onToChange={hourFilter.setTo}
                  onRefresh={() => hourFilter.triggerRefresh(hourHasOverride ? hourOverride.revalidate : revalidate)}
                  spinning={hourFilter.spinning}
                  loading={hourHasOverride && hourOverride.isPlaceholder}
                />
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
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Top Menu Items</h3>
                <p className="text-xs text-gray-400 font-medium mt-0.5">Most ordered dishes</p>
              </div>
              <DateRangeFilter
                compact
                period={itemsFilter.period}
                customDays={itemsFilter.customDays}
                from={itemsFilter.from}
                to={itemsFilter.to}
                onPeriodChange={itemsFilter.setPeriod}
                onCustomDaysChange={itemsFilter.setCustomDays}
                onFromChange={itemsFilter.setFrom}
                onToChange={itemsFilter.setTo}
                onRefresh={() => itemsFilter.triggerRefresh(itemsFilter.isOverridden ? itemsOverride.revalidate : revalidate)}
                spinning={itemsFilter.spinning}
                loading={itemsFilter.isOverridden && itemsOverride.isPlaceholder}
              />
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
        {mostSpendsData
          ? (
            <MostSpends
              categories={mostSpendsData.spendCategories}
              total={mostSpendsData.money.totals.spends}
              filterBar={
                <DateRangeFilter
                  compact
                  period={mostSpendsFilter.period}
                  customDays={mostSpendsFilter.customDays}
                  from={mostSpendsFilter.from}
                  to={mostSpendsFilter.to}
                  onPeriodChange={mostSpendsFilter.setPeriod}
                  onCustomDaysChange={mostSpendsFilter.setCustomDays}
                  onFromChange={mostSpendsFilter.setFrom}
                  onToChange={mostSpendsFilter.setTo}
                  onRefresh={() => mostSpendsFilter.triggerRefresh(mostSpendsFilter.isOverridden ? mostSpendsOverride.revalidate : ins.revalidate)}
                  spinning={mostSpendsFilter.spinning}
                  loading={mostSpendsFilter.isOverridden && mostSpendsOverride.isPlaceholder}
                />
              }
            />
          )
          : <ListCardSkeleton title="Most spends" />}
      </div>

      {ins.data ? (
        <>
          <AreasTable
            areas={(areasData || ins.data).areas}
            filterBar={
              <DateRangeFilter
                compact
                period={areasFilter.period}
                customDays={areasFilter.customDays}
                from={areasFilter.from}
                to={areasFilter.to}
                onPeriodChange={areasFilter.setPeriod}
                onCustomDaysChange={areasFilter.setCustomDays}
                onFromChange={areasFilter.setFrom}
                onToChange={areasFilter.setTo}
                onRefresh={() => areasFilter.triggerRefresh(areasFilter.isOverridden ? areasOverride.revalidate : ins.revalidate)}
                spinning={areasFilter.spinning}
                loading={areasFilter.isOverridden && areasOverride.isPlaceholder}
              />
            }
          />
          <CustomerLists
            c={ins.data.customers}
            topCustomers={(topCustData || ins.data).customers.top}
            topFilterBar={
              <DateRangeFilter
                compact
                period={topCustFilter.period}
                customDays={topCustFilter.customDays}
                from={topCustFilter.from}
                to={topCustFilter.to}
                onPeriodChange={topCustFilter.setPeriod}
                onCustomDaysChange={topCustFilter.setCustomDays}
                onFromChange={topCustFilter.setFrom}
                onToChange={topCustFilter.setTo}
                onRefresh={() => topCustFilter.triggerRefresh(topCustFilter.isOverridden ? topCustOverride.revalidate : ins.revalidate)}
                spinning={topCustFilter.spinning}
                loading={topCustFilter.isOverridden && topCustOverride.isPlaceholder}
              />
            }
          />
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
