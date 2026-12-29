import { useState } from 'react';
import {
  DollarSign,
  Plus,
  Search,
  X,
  Clock,
  Trash2,
  Receipt,
  Wallet,
  Calendar,
  Layers,
  CreditCard,
  Building,
  Wrench,
  Users,
  PackageCheck,
  Loader2,
  AlertTriangle,
  GlassWater,
  FolderCog,
  Tag,
  Pencil,
  Lock,
} from 'lucide-react';
import { useStaleData, invalidateCache } from '../hooks/useStaleData';
import { usePagedList, usePrefetchInto, useDebouncedValue, localDateRange, buildUrl } from '../hooks/usePagedList';
import LoadMoreButton from '../components/LoadMoreButton';
import LoadingBar from '../components/LoadingBar';
import SpendCatalogModal from '../components/SpendCatalogModal';

import { SpendSkeleton } from '../components/Skeleton';
function fmt(n) {
  return Number(n || 0).toLocaleString();
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatFullDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalDateStr(val) {
  if (!val) return getTodayStr();
  const d = new Date(val);
  if (isNaN(d)) return getTodayStr();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getYesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const DEFAULT_CATEGORIES = [
  'Ingredients',
  'Cold Drinks',
  'Utilities',
  'Packaging',
  'Maintenance',
  'Staff',
  'Other',
];

const categoryConfig = {
  Ingredients: { bg: 'bg-emerald-100 text-emerald-800 border-emerald-200', icon: PackageCheck },
  'Cold Drinks': { bg: 'bg-cyan-100 text-cyan-800 border-cyan-200', icon: GlassWater },
  Utilities: { bg: 'bg-blue-100 text-blue-800 border-blue-200', icon: Building },
  Packaging: { bg: 'bg-amber-100 text-amber-800 border-amber-200', icon: Layers },
  Maintenance: { bg: 'bg-purple-100 text-purple-800 border-purple-200', icon: Wrench },
  Staff: { bg: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: Users },
  Other: { bg: 'bg-gray-100 text-gray-800 border-gray-200', icon: Receipt },
};

const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Card', 'Other'];

const SPEND_URL = '/api/spend';
const PAGE_SIZE = 20;

export default function Spend() {
  const [activeCategory, setActiveCategory] = useState('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [editPassword, setEditPassword] = useState('');
  const [expenseToDelete, setExpenseToDelete] = useState(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Dynamic categories & predefined items from MongoDB
  const { data: catalogData, revalidate: revalidateCatalog } = useStaleData('/api/spend/catalog');
  const catalogCategories = Array.isArray(catalogData?.categories) ? catalogData.categories : [];
  const categoryNames = catalogCategories.length
    ? catalogCategories.map((c) => c.name)
    : DEFAULT_CATEGORIES;
  const categoryTabs = ['All', ...categoryNames];

  // Modal form state
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Ingredients');
  const [selectedItem, setSelectedItem] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [spendDate, setSpendDate] = useState(getTodayStr);
  const [saving, setSaving] = useState(false);
  const [keepOpenOnSave, setKeepOpenOnSave] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Every filter is part of the URL: the server filters/paginates, and each
  // filter combination gets its own stale-while-revalidate cache entry.
  const debouncedSearch = useDebouncedValue(search.trim());
  const range = localDateRange(fromDate, toDate);
  const filterParams = {
    from: range?.from,
    to: range?.to,
    q: debouncedSearch,
    tz: new Date().getTimezoneOffset(),
    limit: PAGE_SIZE,
  };
  // Param order matters: this string is the cache key, shared with the prefetch below.
  const urlForCategory = (category) => buildUrl(SPEND_URL, { category, ...filterParams });
  const listUrl = urlForCategory(activeCategory);

  // First page of every category button in one request, so switching is instant.
  usePrefetchInto(
    buildUrl(`${SPEND_URL}/categories`, { categories: categoryTabs.join(','), ...filterParams }),
    urlForCategory
  );
  const {
    data: rawSpendData,
    items: spends,
    hasMore,
    loadMore,
    loadingMore,
    revalidating,
    isPlaceholder,
    revalidate,
    mutateItems,
  } = usePagedList(listUrl, 'spends');

  // Top cards: all-time / today / this month, independent of the filters.
  const totalSpend = rawSpendData?.totalSpend || 0;
  const todaySpend = rawSpendData?.todaySpend || 0;
  const monthSpend = rawSpendData?.monthSpend || 0;
  const totalCount = rawSpendData?.totalCount || 0;
  // Counts per category for the current date + search filter (lowercased keys).
  const categoryCounts = rawSpendData?.categoryCounts || {};
  const filteredCount = rawSpendData?.filteredCount || 0;
  const countFor = (cat) => (cat === 'All' ? filteredCount : categoryCounts[cat.toLowerCase()] || 0);

  // Server already applied date + category + search.
  const filtered = spends;

  const handleOpenModal = () => {
    setEditingExpense(null);
    setEditPassword('');
    setDescription('');
    setAmount('');
    setCategory(categoryNames[0] || 'Ingredients');
    setSelectedItem('');
    setPaymentMethod('Cash');
    setSpendDate(getTodayStr());
    setKeepOpenOnSave(false);
    setSavedNotice('');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingExpense(item);
    setEditPassword('');
    setDescription(item.description || '');
    setAmount(item.amount != null ? String(item.amount) : '');
    setCategory(item.category || categoryNames[0] || 'Other');
    setSelectedItem('');
    setPaymentMethod(item.paymentMethod || 'Cash');
    setSpendDate(toLocalDateStr(item.timestamp));
    setKeepOpenOnSave(false);
    setSavedNotice('');
    setErrorMsg('');
    setIsModalOpen(true);
  };

  const openDeleteModal = (item) => {
    setExpenseToDelete(item);
    setDeletePassword('');
    setDeleteError('');
  };

  const selectedCategoryObj = catalogCategories.find((c) => c.name === category);
  const categoryItems = Array.isArray(selectedCategoryObj?.items) ? selectedCategoryObj.items : [];

  const handleCloseModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingExpense(null);
    setEditPassword('');
  };

  const handleAddSpend = async (e) => {
    e.preventDefault();
    if (!description.trim()) {
      setErrorMsg('Please enter a description for the expense.');
      return;
    }
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMsg('Please enter a valid amount greater than 0.');
      return;
    }
    if (editingExpense && !editPassword) {
      setErrorMsg('Please enter your login password to update this expense.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSavedNotice('');

    try {
      const now = new Date();
      let timestamp = now.toISOString();
      if (spendDate) {
        const [y, m, d] = spendDate.split('-').map(Number);
        if (y && m && d) {
          const baseDate = editingExpense?.timestamp ? new Date(editingExpense.timestamp) : now;
          const timeSource = !isNaN(baseDate) ? baseDate : now;
          timestamp = new Date(
            y,
            m - 1,
            d,
            timeSource.getHours(),
            timeSource.getMinutes(),
            timeSource.getSeconds(),
            timeSource.getMilliseconds()
          ).toISOString();
        }
      }
      const isEditing = Boolean(editingExpense);
      const url = isEditing ? `/api/spend/${editingExpense._id}` : '/api/spend';
      const res = await fetch(url, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          description: description.trim(),
          amount: numAmount,
          category,
          paymentMethod,
          timestamp,
          ...(isEditing ? { password: editPassword } : {}),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        if (isEditing && data.spend) {
          mutateItems((list) => list.map((it) => (it._id === data.spend._id ? data.spend : it)));
        }
        invalidateCache('/api/analytics');
        ['/api/insights?days=7', '/api/insights?days=30', '/api/insights?days=90'].forEach(invalidateCache);
        await revalidate();
        if (!isEditing && keepOpenOnSave) {
          // Keep category, payment method, and date; clear item/description/amount for the next entry
          setDescription('');
          setAmount('');
          setSelectedItem('');
          setSavedNotice(`Added "${description.trim()}" (Rs. ${fmt(numAmount)}) to ${category}.`);
        } else {
          setIsModalOpen(false);
          setEditingExpense(null);
          setEditPassword('');
        }
      } else {
        setErrorMsg(data.error || (isEditing ? 'Failed to update expense.' : 'Failed to record spend.'));
      }
    } catch {
      setErrorMsg('Network error. Please try again.');
    }
    setSaving(false);
  };

  const handleConfirmDelete = async (e) => {
    e?.preventDefault();
    if (!expenseToDelete) return;
    if (!deletePassword) {
      setDeleteError('Please enter your login password.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/spend/${expenseToDelete._id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const deletedId = expenseToDelete._id;
        mutateItems((items) => items.filter((it) => it._id !== deletedId));
        invalidateCache('/api/analytics');
        ['/api/insights?days=7', '/api/insights?days=30', '/api/insights?days=90'].forEach(invalidateCache);
        await revalidate();
        setExpenseToDelete(null);
        setDeletePassword('');
      } else {
        setDeleteError(data.error || 'Failed to delete expense.');
      }
    } catch {
      setDeleteError('Network error. Please try again.');
    }
    setDeleting(false);
  };

  // Only block on first ever load
  if (!rawSpendData && revalidating) {
    return <SpendSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Overview Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Total Spent</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">Rs. {fmt(totalSpend)}</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-orange-50 text-brand-500 flex items-center justify-center">
              <Wallet size={22} />
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">{totalCount} total transaction{totalCount !== 1 ? 's' : ''}</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Today's Spend</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">Rs. {fmt(todaySpend)}</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Clock size={22} />
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">Recorded since midnight</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">This Month</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">Rs. {fmt(monthSpend)}</p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Calendar size={22} />
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">Current billing cycle</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Categories</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">
                {Object.keys(rawSpendData?.byCategory || {}).length}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Layers size={22} />
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">Active expense types</p>
        </div>
      </div>

      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex items-center gap-2">
          <h2 className="text-2xl font-bold text-gray-900">Spend & Expenses</h2>
          {revalidating && (
            <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Refreshing..." />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Date Filter Bar */}
          <div className="flex flex-col gap-1.5 bg-white p-1.5 rounded-xl shadow-2xs border border-gray-200 shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => { setFromDate(''); setToDate(''); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  !fromDate && !toDate
                    ? 'bg-brand-50 text-brand-600 font-bold border border-brand-200'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                All Dates
              </button>
              <button
                type="button"
                onClick={() => { const t = getTodayStr(); setFromDate(t); setToDate(t); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  fromDate === getTodayStr() && toDate === getTodayStr()
                    ? 'bg-brand-50 text-brand-600 font-bold border border-brand-200'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => { const y = getYesterdayStr(); setFromDate(y); setToDate(y); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  fromDate === getYesterdayStr() && toDate === getYesterdayStr()
                    ? 'bg-brand-50 text-brand-600 font-bold border border-brand-200'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                Yesterday
              </button>
            </div>

            <div className="flex items-center gap-1.5 pt-1 border-t border-gray-100 px-1">
              <Calendar size={13} className="text-gray-400 shrink-0" />
              <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
                <span>From</span>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="text-xs text-gray-700 bg-transparent focus:outline-none cursor-pointer"
                  title="From date (empty = from first expense)"
                />
              </label>
              <span className="text-gray-300 text-xs">–</span>
              <label className="flex items-center gap-1 text-[11px] font-medium text-gray-400">
                <span>To</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                  className="text-xs text-gray-700 bg-transparent focus:outline-none cursor-pointer"
                  title="To date (empty = till now)"
                />
              </label>
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => { setFromDate(''); setToDate(''); }}
                  className="text-gray-400 hover:text-gray-600 p-0.5 rounded hover:bg-gray-100 ml-auto"
                  title="Clear date filter"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="relative flex-1 sm:flex-initial">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expenses..."
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm w-full sm:w-72 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-white"
            />
          </div>

          <button
            type="button"
            onClick={() => setIsCatalogOpen(true)}
            className="flex items-center gap-2 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-sm font-medium transition-colors shadow-sm whitespace-nowrap shrink-0"
          >
            <FolderCog size={16} />
            <span>Add &amp; Update Categories</span>
          </button>

          <button
            onClick={handleOpenModal}
            className="flex items-center gap-2 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-sm font-medium transition-colors shadow-sm shrink-0"
          >
            <Plus size={18} />
            <span>Add Spend</span>
          </button>
        </div>
      </div>

      {/* Category Filter Tabs (same compact pill style as Orders page) */}
      <div className="flex gap-2 flex-wrap">
        {categoryTabs.map((cat) => {
          const count = countFor(cat);

          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeCategory === cat
                  ? 'bg-brand-500 text-white shadow-xs'
                  : 'bg-white text-gray-600 hover:bg-gray-100 shadow-2xs border border-gray-100'
              }`}
            >
              {cat}
              <span className="ml-1.5 text-xs opacity-75">
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Spends Cards Grid -- dimmed with a loading bar while a new filter loads */}
      <div className="relative">
      <div className="absolute -top-3 inset-x-0"><LoadingBar active={isPlaceholder} /></div>
      <div className={`space-y-6 transition-opacity duration-150 ${isPlaceholder ? 'opacity-50 pointer-events-none' : ''}`}>
      {filtered.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-xl shadow-sm text-gray-400">
          <Receipt size={48} className="mx-auto mb-3 opacity-40" />
          <p className="font-medium">{search ? 'No expenses match your search' : 'No expenses recorded yet'}</p>
          <p className="text-xs text-gray-400 mt-1">Click "Add Spend" above to log your first restaurant expense.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const cat = item.category || 'Other';
            const catStyle = categoryConfig[cat] || { bg: 'bg-gray-100 text-gray-800 border-gray-200', icon: Tag };
            const CatIcon = catStyle.icon;

            return (
              <div
                key={item._id}
                className="bg-white rounded-xl shadow-sm p-5 flex flex-col justify-between hover:shadow-md transition-shadow animate-fade-in border border-gray-100"
              >
                <div>
                  {/* Top badges */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${catStyle.bg}`}
                    >
                      <CatIcon size={12} />
                      {cat}
                    </span>

                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 flex items-center gap-1">
                      <CreditCard size={11} />
                      {item.paymentMethod || 'Cash'}
                    </span>
                  </div>

                  {/* Amount */}
                  <div className="mb-2">
                    <p className="text-2xl font-black text-gray-900 tracking-tight">
                      Rs. {fmt(item.amount)}
                    </p>
                  </div>

                  {/* Description */}
                  <p className="text-sm text-gray-700 font-medium whitespace-pre-wrap line-clamp-3 mb-4">
                    {item.description}
                  </p>
                </div>

                {/* Footer timestamp & actions */}
                <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-400">
                  <div className="flex items-center gap-1.5" title={formatFullDate(item.timestamp)}>
                    <Clock size={13} />
                    <span>{timeAgo(item.timestamp)}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="text-gray-400 hover:text-brand-600 p-1.5 rounded-lg hover:bg-brand-50 transition-colors"
                      title="Update expense"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteModal(item)}
                      className="text-gray-400 hover:text-red-500 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                      title="Delete expense"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <LoadMoreButton
          onClick={loadMore}
          loading={loadingMore}
          label={`Load more (${Math.max(0, countFor(activeCategory) - spends.length)} remaining)`}
        />
      )}
      </div>
      </div>

      {/* Add Spend Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-fade-in">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-50 text-brand-500 flex items-center justify-center">
                  <DollarSign size={18} />
                </div>
                <h3 className="font-bold text-lg text-gray-900">
                  {editingExpense ? 'Update Expense' : 'Add New Spend'}
                </h3>
              </div>
              <button
                onClick={handleCloseModal}
                disabled={saving}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleAddSpend} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-medium">
                  {errorMsg}
                </div>
              )}
              {savedNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-lg font-medium">
                  {savedNotice}
                </div>
              )}

              {/* Amount */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Amount (Rs.) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-semibold text-sm">
                    Rs.
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 3500"
                    className="w-full pl-11 pr-4 py-2.5 border border-gray-200 rounded-xl text-base font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows="3"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What was this expense for? (e.g. 5kg Chicken & Sauces from Metro)"
                  className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50 resize-none"
                />
              </div>

              {/* Category & Predefined Item */}
              <div className={categoryItems.length > 0 ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setSelectedItem('');
                    }}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  >
                    {categoryNames.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {categoryItems.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                      Item (Optional)
                    </label>
                    <select
                      value={selectedItem}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedItem(val);
                        const itemObj = categoryItems.find((it) => it.name === val);
                        if (itemObj) {
                          setDescription(itemObj.name);
                          if (Number(itemObj.defaultPrice) > 0 && !amount) {
                            setAmount(String(itemObj.defaultPrice));
                          }
                        }
                      }}
                      className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                    >
                      <option value="">-- Custom / Manual --</option>
                      {categoryItems.map((it) => (
                        <option key={it._id || it.name} value={it.name}>
                          {it.name}{Number(it.defaultPrice) > 0 ? ` (Rs. ${fmt(it.defaultPrice)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Payment Method & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Date
                  </label>
                  <input
                    type="date"
                    value={spendDate}
                    onChange={(e) => setSpendDate(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  />
                </div>
              </div>

              {editingExpense && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Login Password <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    <input
                      type="password"
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      required
                      placeholder="Enter login password to update"
                      autoComplete="current-password"
                      className="w-full pl-9 pr-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                    />
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="pt-3 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={saving}
                  className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  Cancel
                </button>
                {editingExpense ? (
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex items-center gap-1.5 px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 whitespace-nowrap"
                  >
                    {saving ? (
                      <>
                        <Loader2 size={16} className="animate-spin-slow" />
                        <span>Updating...</span>
                      </>
                    ) : (
                      <>
                        <Pencil size={15} />
                        <span>Update Expense</span>
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="submit"
                      onClick={() => setKeepOpenOnSave(true)}
                      disabled={saving}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 whitespace-nowrap"
                    >
                      {saving && keepOpenOnSave ? (
                        <>
                          <Loader2 size={16} className="animate-spin-slow" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <Plus size={16} />
                          <span>Add More</span>
                        </>
                      )}
                    </button>
                    <button
                      type="submit"
                      onClick={() => setKeepOpenOnSave(false)}
                      disabled={saving}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 whitespace-nowrap"
                    >
                      {saving && !keepOpenOnSave ? (
                        <>
                          <Loader2 size={16} className="animate-spin-slow" />
                          <span>Recording...</span>
                        </>
                      ) : (
                        <>
                          <Plus size={16} />
                          <span>Save Expense</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (2-step with login password) */}
      {expenseToDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmDelete} className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-fade-in p-6">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 mx-auto mb-4">
              <AlertTriangle size={24} />
            </div>

            <h3 className="font-bold text-lg text-gray-900 text-center mb-1">
              Delete Expense?
            </h3>

            <p className="text-sm text-gray-500 text-center mb-4">
              Are you sure you want to delete the expense of{' '}
              <span className="font-bold text-gray-900">
                Rs. {fmt(expenseToDelete.amount)}
              </span>{' '}
              for <span className="italic text-gray-700 font-medium">"{expenseToDelete.description}"</span>? This will remove it permanently from your records.
            </p>

            {deleteError && (
              <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                {deleteError}
              </div>
            )}

            <div className="mb-5">
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                Login Password <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  required
                  autoFocus
                  placeholder="Enter login password to confirm"
                  autoComplete="current-password"
                  className="w-full pl-9 pr-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent bg-gray-50/50"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => !deleting && setExpenseToDelete(null)}
                disabled={deleting}
                className="flex-1 py-2.5 px-4 border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleting || !deletePassword}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-50"
              >
                {deleting ? (
                  <>
                    <Loader2 size={16} className="animate-spin-slow" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={16} />
                    <span>Delete</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      <SpendCatalogModal
        open={isCatalogOpen}
        onClose={() => setIsCatalogOpen(false)}
        categories={catalogCategories}
        onCatalogChanged={async () => {
          invalidateCache('/api/spend/catalog');
          await revalidateCatalog();
          revalidate();
        }}
      />
    </div>
  );
}
