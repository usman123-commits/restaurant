import { useState, useCallback, useEffect } from 'react';
import {
  ShoppingBag,
  Clock,
  MapPin,
  Phone,
  ChevronDown,
  ChevronUp,
  Search,
  Plus,
  X,
  Trash2,
  UtensilsCrossed,
  Loader2,
  Calendar,
  Printer,
  Pencil,
  Lock,
  Banknote,
} from 'lucide-react';
import { useStaleData, invalidateCache } from '../hooks/useStaleData';
import LoadMoreButton from '../components/LoadMoreButton';
import LoadingBar from '../components/LoadingBar';
import { TAB_NAMES as tabs, isDineIn, isPhoneCall, isTakeAway, matchesTab } from '../../server/shared/orderTabs.js';
import { DEFAULT_AREAS } from '../../server/shared/deliveryAreas.js';
import { PAYMENT_METHODS } from '../../server/shared/paymentMethods.js';
import { usePagedList, usePrefetchInto, useDebouncedValue, localDateRange, buildUrl } from '../hooks/usePagedList';

import { OrdersSkeleton } from '../components/Skeleton';
import OrderReceipt from '../components/OrderReceipt';
function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

function fmt(n) {
  if (n == null || n === '') return '0';
  const num = Number(String(n).replace(/[^0-9.\-]/g, ''));
  return isNaN(num) ? '0' : num.toLocaleString('en-PK');
}

function parseItems(items) {
  if (!items) return [];
  if (Array.isArray(items)) return items;
  try {
    const parsed = JSON.parse(items);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return items.split(',').map(s => ({ name: s.trim() })).filter(i => i.name);
  }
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

// Pakistan Standard Time (Asia/Karachi) is permanently UTC+05:00 with no DST.
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

function toKarachiParts(val = new Date()) {
  const d = val instanceof Date ? val : new Date(val);
  const safe = isNaN(d.getTime()) ? new Date() : d;
  const pkt = new Date(safe.getTime() + PKT_OFFSET_MS);
  const year = pkt.getUTCFullYear();
  const month = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(pkt.getUTCDate()).padStart(2, '0');
  const h24 = pkt.getUTCHours();
  const minute = String(pkt.getUTCMinutes()).padStart(2, '0');
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    dateStr: `${year}-${month}-${day}`,
    hour: String(h12).padStart(2, '0'),
    minute,
    period,
  };
}

function normalizeHour(val) {
  const n = parseInt(String(val || '').replace(/\D/g, ''), 10);
  if (isNaN(n) || n < 1) return '12';
  return String(Math.min(12, n)).padStart(2, '0');
}

function normalizeMinute(val) {
  const n = parseInt(String(val || '').replace(/\D/g, ''), 10);
  if (isNaN(n) || n < 0) return '00';
  return String(Math.min(59, n)).padStart(2, '0');
}

function karachiToUtcIso(dateStr, hourStr, minuteStr, period) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return new Date().toISOString();
  let h = Number(normalizeHour(hourStr));
  const min = Number(normalizeMinute(minuteStr));
  if (period === 'AM') {
    if (h === 12) h = 0;
  } else if (h !== 12) {
    h += 12;
  }
  return new Date(Date.UTC(y, m - 1, d, h, min, 0, 0) - PKT_OFFSET_MS).toISOString();
}

function formatPhoneNumber(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  }
  digits = digits.slice(0, 11);
  return digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
}

function getYesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const statusConfig = {
  preparing: { bg: 'bg-yellow-100 text-yellow-800 border-yellow-200', label: 'Preparing' },
  on_the_way: { bg: 'bg-blue-100 text-blue-800 border-blue-200', label: 'On the Way' },
  delivered: { bg: 'bg-green-100 text-green-800 border-green-200', label: 'Delivered' },
  served: { bg: 'bg-green-100 text-green-800 border-green-200', label: 'Served' },
  cancelled: { bg: 'bg-red-100 text-red-800 border-red-200', label: 'Cancelled' },
};

const ORDERS_URL = '/api/orders';
const PAGE_SIZE = 20;
// Auto-refresh for views where new orders or status changes can appear.
const LIVE_REFRESH_MS = 30000;
const HISTORY_TABS = new Set(['Delivered', 'Served', 'Cancelled']);

export default function Orders() {
  const [activeTab, setActiveTab] = useState('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const [printOnCreate, setPrintOnCreate] = useState(false);
  const [search, setSearch] = useState('');

  // Modal State for Manual Dine-In Order
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [profileName, setProfileName] = useState('Dine-In Customer');
  const [phone, setPhone] = useState('');
  // New Order form: 'dine_in' (eaten here) or 'phone_call' (taken by phone, delivered by rider)
  const [newOrderType, setNewOrderType] = useState('dine_in');
  const [orderDate, setOrderDate] = useState(() => toKarachiParts().dateStr);
  const [orderHour, setOrderHour] = useState(() => toKarachiParts().hour);
  const [orderMinute, setOrderMinute] = useState(() => toKarachiParts().minute);
  const [orderPeriod, setOrderPeriod] = useState(() => toKarachiParts().period);
  const [deliveryArea, setDeliveryArea] = useState('');
  const [customDeliveryCharge, setCustomDeliveryCharge] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('By Hand');
  const [phoneSuggestions, setPhoneSuggestions] = useState([]);
  const [showPhoneSuggestions, setShowPhoneSuggestions] = useState(false);
  const [notes, setNotes] = useState('');
  const [orderItems, setOrderItems] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedItemName, setSelectedItemName] = useState('');
  const [itemQty, setItemQty] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // 2-step Update & Delete state (requires login password)
  const [editingOrder, setEditingOrder] = useState(null);
  const [editStatus, setEditStatus] = useState('preparing');
  const [editPassword, setEditPassword] = useState('');
  const [orderToDelete, setOrderToDelete] = useState(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Every filter is part of the URL: the server filters/paginates, and each
  // filter combination gets its own stale-while-revalidate cache entry.
  const debouncedSearch = useDebouncedValue(search.trim());
  const range = localDateRange(fromDate, toDate);
  const filterParams = { from: range?.from, to: range?.to, q: debouncedSearch, limit: PAGE_SIZE };
  // Param order matters: this string is the cache key, shared with the prefetch below.
  const urlForTab = (tab) => buildUrl(ORDERS_URL, { tab, ...filterParams });
  const listUrl = urlForTab(activeTab);

  // First page of every tab in one request, so switching tabs is instant.
  // Re-runs when date or search change (all tabs share those).
  usePrefetchInto(buildUrl(`${ORDERS_URL}/tabs`, filterParams), urlForTab);
  const {
    data: rawOrders,
    items: orders,
    hasMore,
    loadMore,
    loadingMore,
    revalidating,
    isPlaceholder,
    revalidate,
    mutateItems,
  } = usePagedList(listUrl, 'orders', {
    // Live views refresh on their own; finished orders and past days only on open.
    pollInterval: !HISTORY_TABS.has(activeTab) && (!toDate || toDate >= getTodayStr())
      ? LIVE_REFRESH_MS
      : 0,
  });
  const counts = rawOrders?.counts || {};
  const summary = rawOrders?.summary;

  // Fetch menu items for the item picker
  const { data: rawMenu } = useStaleData('/api/menu');
  const menuList = Array.isArray(rawMenu) ? rawMenu : [];
  const categories = ['All', ...new Set(menuList.map((m) => m.category).filter(Boolean))];

  // Delivery areas for On Call orders (from Settings -> WhatsApp bot, falling back to defaults)
  const { data: botSettings } = useStaleData('/api/settings/bot');
  const deliveryAreas = botSettings?.deliveryAreas?.length ? botSettings.deliveryAreas : DEFAULT_AREAS;

  // Phone number autocomplete suggestions across all order types
  useEffect(() => {
    if (!isCreateModalOpen) {
      setPhoneSuggestions([]);
      return;
    }
    const q = phone.trim();
    if (!/\d/.test(q)) {
      setPhoneSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/orders/customers?q=${encodeURIComponent(q)}`, {
          credentials: 'include',
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const json = await res.json();
        setPhoneSuggestions(Array.isArray(json.customers) ? json.customers : []);
      } catch {
        // aborted or network error
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [isCreateModalOpen, phone]);

  const availableItems = selectedCategory === 'All'
    ? menuList
    : menuList.filter((m) => m.category === selectedCategory);

  const updateStatus = useCallback(async (orderId, newStatus) => {
    setUpdatingId(orderId);
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        // Rows from "Load more" pages live outside the cache -- patch them locally.
        mutateItems((items) => items.map((o) => (o.orderId === orderId ? { ...o, status: newStatus } : o)));
      }
      // Refresh page 1 + tab counts.
      revalidate();
    } catch {
      // silent
    } finally {
      setUpdatingId(null);
    }
  }, [revalidate, mutateItems]);

  useEffect(() => {
    if (!printError) return;
    const t = setTimeout(() => setPrintError(''), 4000);
    return () => clearTimeout(t);
  }, [printError]);

  const handlePrintOrder = useCallback((order) => {
    if (isPrinting) return;
    if (!order || !order.orderId) {
      setPrintError('Cannot print: order details are missing.');
      return;
    }
    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      setPrintError('Printing is not supported in this browser.');
      return;
    }
    setPrintError('');
    setIsPrinting(true);
    setReceiptOrder(order);
  }, [isPrinting]);

  useEffect(() => {
    if (!receiptOrder) return;

    let cleanedUp = false;
    let fallbackTimer = null;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('afterprint', cleanup);
      setIsPrinting(false);
      setReceiptOrder(null);
    };

    window.addEventListener('afterprint', cleanup);
    // Safety fallback in case afterprint does not fire under --kiosk-printing
    fallbackTimer = setTimeout(cleanup, 2500);

    const frame = requestAnimationFrame(() => {
      try {
        window.print();
      } catch (err) {
        setPrintError(err?.message || 'Failed to trigger browser print.');
        cleanup();
      }
    });

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', cleanup);
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [receiptOrder]);

  // Handle adding an item from menu to current order
  const handleAddItemToOrder = () => {
    if (!selectedItemName) {
      setFormError('Please select an item to add.');
      return;
    }
    const menuItem = menuList.find((m) => (m.item || m.name) === selectedItemName);
    if (!menuItem) return;

    const price = parseFloat(menuItem.price) || 0;
    const qty = parseInt(itemQty, 10) || 1;

    setOrderItems((prev) => {
      const existingIndex = prev.findIndex((it) => it.name === selectedItemName);
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex].qty += qty;
        return updated;
      }
      return [...prev, { name: selectedItemName, price, qty }];
    });

    setSelectedItemName('');
    setItemQty(1);
    setFormError('');
  };

  const handleUpdateItemQty = (index, delta) => {
    setOrderItems((prev) => {
      const updated = [...prev];
      const newQty = updated[index].qty + delta;
      if (newQty <= 0) {
        return updated.filter((_, i) => i !== index);
      }
      updated[index].qty = newQty;
      return updated;
    });
  };

  const handleRemoveItem = (index) => {
    setOrderItems((prev) => prev.filter((_, i) => i !== index));
  };

  const selectedAreaObj = newOrderType === 'phone_call'
    ? deliveryAreas.find((a) => a.name === deliveryArea)
    : null;
  const deliveryCharge = newOrderType !== 'phone_call'
    ? 0
    : deliveryArea === 'Others'
      ? Math.max(0, Number(customDeliveryCharge) || 0)
      : deliveryArea === 'No DC'
        ? 0
        : (selectedAreaObj ? (Number(selectedAreaObj.charge) || 0) : 0);
  const itemsSubtotal = orderItems.reduce((sum, it) => sum + (it.price * it.qty), 0);
  const orderTotal = itemsSubtotal + deliveryCharge;

  const openEditModal = (order) => {
    const type = isDineIn(order)
      ? 'dine_in'
      : isTakeAway(order)
        ? 'take_away'
        : isPhoneCall(order)
          ? 'phone_call'
          : (order.orderType || 'phone_call');
    const area = order.deliveryArea || '';
    const isPresetOrNoDc = !area || area === 'No DC' || deliveryAreas.some((a) => a.name === area);

    const pkt = toKarachiParts(order.timestamp);
    setEditingOrder(order);
    setNewOrderType(type === 'delivery' ? 'phone_call' : type);
    setOrderDate(pkt.dateStr);
    setOrderHour(pkt.hour);
    setOrderMinute(pkt.minute);
    setOrderPeriod(pkt.period);
    setProfileName(order.profileName || '');
    setPhone(order.phone && order.phone !== 'not_provided' ? formatPhoneNumber(order.phone) : '');
    setDeliveryArea(area ? (isPresetOrNoDc ? area : 'Others') : '');
    setCustomDeliveryCharge(
      area === 'Others' || (!isPresetOrNoDc && area)
        ? String(Number(order.deliveryCharge) || 0)
        : ''
    );
    setDeliveryAddress(
      type === 'dine_in' && String(order.deliveryAddress || '').toLowerCase() === 'dine in'
        ? ''
        : (order.deliveryAddress || '')
    );
    setPaymentMethod(order.paymentMethod || 'By Hand');
    setNotes(order.notes || '');
    setOrderItems(
      parseItems(order.items).map((it) => ({
        name: it.name || it.item || '',
        price: Number(it.price) || 0,
        qty: Number(it.quantity || it.qty) || 1,
      }))
    );
    setEditStatus((order.status || 'preparing').toLowerCase());
    setEditPassword('');
    setSelectedItemName('');
    setItemQty(1);
    setPhoneSuggestions([]);
    setShowPhoneSuggestions(false);
    setFormError('');
    setIsCreateModalOpen(true);
  };

  const openDeleteModal = (order) => {
    setOrderToDelete(order);
    setDeletePassword('');
    setDeleteError('');
  };

  const handleConfirmDeleteOrder = async (e) => {
    e.preventDefault();
    if (!orderToDelete) return;
    if (!deletePassword) {
      setDeleteError('Please enter your login password.');
      return;
    }

    setDeleting(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderToDelete.orderId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const deletedId = orderToDelete.orderId;
        mutateItems((list) => list.filter((o) => o.orderId !== deletedId));
        invalidateCache('/api/analytics');
        ['/api/insights?days=7', '/api/insights?days=30', '/api/insights?days=90'].forEach(invalidateCache);
        revalidate();
        setOrderToDelete(null);
        setDeletePassword('');
      } else {
        setDeleteError(data.error || 'Failed to delete order.');
      }
    } catch {
      setDeleteError('Network error. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (orderItems.length === 0) {
      setFormError('Please add at least one item to the order.');
      return;
    }
    const onCall = newOrderType === 'phone_call';
    const takeAway = newOrderType === 'take_away';
    if (onCall && !deliveryArea.trim()) {
      setFormError('Delivery area is required for phone orders.');
      return;
    }
    if (editingOrder && !editPassword) {
      setFormError('Please enter your login password to update this order.');
      return;
    }

    setSubmitting(true);
    setFormError('');

    try {
      const finalPhone = phone.trim() ? phone.trim() : 'not_provided';
      const timestamp = orderDate
        ? karachiToUtcIso(orderDate, orderHour, orderMinute, orderPeriod)
        : new Date().toISOString();
      const isEditing = Boolean(editingOrder);
      const url = isEditing
        ? `/api/orders/${encodeURIComponent(editingOrder.orderId)}`
        : '/api/orders';
      const res = await fetch(url, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          profileName: profileName.trim() || (onCall ? 'Phone Customer' : takeAway ? 'TakeAway Customer' : 'Dine-In Customer'),
          phone: finalPhone,
          deliveryAddress: onCall || takeAway ? deliveryAddress.trim() : 'Dine In',
          deliveryArea: onCall ? deliveryArea.trim() : '',
          deliveryCharge,
          paymentMethod,
          orderType: newOrderType,
          timestamp,
          items: orderItems,
          totalAmount: orderTotal,
          notes: notes.trim(),
          status: isEditing ? editStatus : 'preparing',
          ...(isEditing ? { password: editPassword } : {}),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const shouldPrint = !isEditing && printOnCreate;
        const savedOrder = data.order;
        if (isEditing && savedOrder) {
          mutateItems((list) => list.map((o) => (o.orderId === savedOrder.orderId ? savedOrder : o)));
        }
        invalidateCache('/api/analytics');
        ['/api/insights?days=7', '/api/insights?days=30', '/api/insights?days=90'].forEach(invalidateCache);
        await revalidate();
        setIsCreateModalOpen(false);
        setEditingOrder(null);
        setEditPassword('');
        setPrintOnCreate(false);
        // Reset form
        const pktNow = toKarachiParts();
        setNewOrderType('dine_in');
        setOrderDate(pktNow.dateStr);
        setOrderHour(pktNow.hour);
        setOrderMinute(pktNow.minute);
        setOrderPeriod(pktNow.period);
        setDeliveryArea('');
        setCustomDeliveryCharge('');
        setDeliveryAddress('');
        setPaymentMethod('By Hand');
        setPhoneSuggestions([]);
        setShowPhoneSuggestions(false);
        setProfileName('Dine-In Customer');
        setPhone('');
        setNotes('');
        setOrderItems([]);
        setSelectedItemName('');
        setItemQty(1);
        if (shouldPrint && savedOrder) {
          handlePrintOrder(savedOrder);
        }
      } else {
        setFormError(data.error || (isEditing ? 'Failed to update order' : 'Failed to create order'));
      }
    } catch {
      setFormError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Server already applied date + tab + search. Re-check the tab only, so an order
  // whose status was just changed leaves the current tab without waiting for a refetch.
  // While a new filter loads, keep the previous list exactly as it was (dimmed),
  // rather than re-filtering it into a partial or empty answer.
  const filtered = isPlaceholder ? orders : orders.filter((o) => matchesTab(o, activeTab));

  // Only show spinner on absolute first load (no stale data yet)
  if (!rawOrders && revalidating) {
    return <OrdersSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-gray-900">Orders</h2>
            {revalidating && (
              <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Refreshing..." />
            )}
          </div>

          {/* Compact Summary Cards (reflect date & search filter only, not status tab) */}
          <div className="flex items-center gap-2.5 flex-wrap sm:ml-6">
            <div className="bg-white rounded-xl shadow-2xs border border-gray-200 px-3.5 py-1.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-500 flex items-center justify-center shrink-0">
                <ShoppingBag size={14} />
              </div>
              <div className="leading-tight">
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Total Orders</p>
                <p className="text-sm font-bold text-gray-900">{fmt(summary?.totalOrders ?? counts.All ?? 0)}</p>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-2xs border border-gray-200 px-3.5 py-1.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Banknote size={14} />
              </div>
              <div className="leading-tight">
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Total Amount</p>
                <p className="text-sm font-bold text-gray-900">Rs. {fmt(summary?.totalAmount ?? 0)}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search orders..."
              className="pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm w-48 sm:w-64 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-white"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const pktNow = toKarachiParts();
              setEditingOrder(null);
              setEditPassword('');
              setNewOrderType('dine_in');
              setOrderDate(pktNow.dateStr);
              setOrderHour(pktNow.hour);
              setOrderMinute(pktNow.minute);
              setOrderPeriod(pktNow.period);
              setDeliveryArea('');
              setCustomDeliveryCharge('');
              setDeliveryAddress('');
              setPaymentMethod('By Hand');
              setPhoneSuggestions([]);
              setShowPhoneSuggestions(false);
              setProfileName('Dine-In Customer');
              setPhone('');
              setNotes('');
              setOrderItems([]);
              setFormError('');
              setIsCreateModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm shrink-0"
          >
            <Plus size={18} />
            <span>New Order</span>
          </button>
        </div>
      </div>

      {/* Tabs and Date Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 bg-white/40 p-1.5 rounded-2xl">
        {/* Status / Type Tabs */}
        <div className="flex gap-2 flex-wrap">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-brand-500 text-white shadow-xs'
                  : 'bg-white text-gray-600 hover:bg-gray-100 shadow-2xs border border-gray-100'
              }`}
            >
              {tab}
              <span className="ml-1.5 text-xs opacity-75">
                ({counts[tab] ?? 0})
              </span>
            </button>
          ))}
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-col gap-1.5 bg-white p-1.5 rounded-xl shadow-2xs border border-gray-200 shrink-0 self-start md:self-auto">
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
                title="From date (empty = from first order)"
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
      </div>

      {/* Orders grid -- dimmed with a loading bar while a new filter loads */}
      <div className="relative">
      <div className="absolute -top-3 inset-x-0"><LoadingBar active={isPlaceholder} /></div>
      <div className={`space-y-6 transition-opacity duration-150 ${isPlaceholder ? 'opacity-50 pointer-events-none' : ''}`}>
      {filtered.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <ShoppingBag size={48} className="mx-auto mb-3 opacity-40" />
          <p>{search ? 'No orders match your search' : 'No orders found'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((order) => {
            const items = parseItems(order.items);
            const cfg = statusConfig[(order.status || 'preparing').toLowerCase()] || statusConfig.preparing;
            const dineIn = isDineIn(order);
            const takeAway = isTakeAway(order);
            const statusLabel = dineIn
              ? ((order.status || 'preparing').toLowerCase() === 'delivered' ? 'Served' : cfg.label)
              : cfg.label;

            return (
              <div
                key={order.orderId}
                className="bg-white rounded-xl shadow-sm p-5 animate-fade-in flex flex-col h-full"
              >
                {/* Header -- line 1: order ID; line 2: type badge + name, status on the right. */}
                <div className="mb-3 space-y-1">
                  <p className="font-semibold text-gray-900 truncate" title={`#${order.orderId || '---'}`}>
                    #{order.orderId || '---'}
                  </p>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      {dineIn && (
                        <span className="shrink-0 whitespace-nowrap text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-orange-50 text-brand-600 border border-orange-100">
                          Dine In
                        </span>
                      )}
                      {isPhoneCall(order) && (
                        <span className="shrink-0 whitespace-nowrap text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-100">
                          On Call
                        </span>
                      )}
                      {takeAway && (
                        <span className="shrink-0 whitespace-nowrap text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-100">
                          TakeAway
                        </span>
                      )}
                      <p className="text-sm text-gray-500 truncate">{order.profileName || order.phone}</p>
                    </div>
                    <span className={`shrink-0 whitespace-nowrap text-xs font-medium px-2.5 py-1 rounded-full ${cfg.bg}`}>
                      {statusLabel}
                    </span>
                  </div>
                </div>

                {/* Items -- flex-1 stretches this section to match the tallest card in the row */}
                <div className="flex-1 border-t border-gray-100 pt-3 mb-3">
                  {items.length > 0 ? (
                    <ul className="space-y-1">
                      {items.map((item, i) => (
                        <li key={i} className="text-sm text-gray-600 flex justify-between gap-2">
                          <span className="min-w-0">
                            {item.quantity || item.qty || 1}x {item.name || item.item || item}
                          </span>
                          {item.price != null && (
                            <span className="text-gray-400 shrink-0">Rs. {fmt(item.price * (item.quantity || item.qty || 1))}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-400 italic">{order.items || 'No items info'}</p>
                  )}
                </div>

                {/* Footer info -- dedicated fixed slots so every card aligns across a row */}
                <div className="border-t border-gray-100 pt-3 pb-3 space-y-1.5">
                  {(() => {
                    const deliveryCharge = Number(order.deliveryCharge) || 0;
                    const computedItems = items.reduce(
                      (s, it) => s + (Number(it?.price) || 0) * (Number(it?.quantity || it?.qty) || 1),
                      0
                    );
                    const itemsCharge = order.subtotal != null
                      ? Number(order.subtotal)
                      : (computedItems > 0 ? computedItems : Math.max(0, (Number(order.totalAmount) || 0) - deliveryCharge));
                    return (
                      <div className="space-y-1 text-xs text-gray-500 pb-1">
                        <div className="flex items-center justify-between">
                          <span>Items</span>
                          <span>Rs. {fmt(itemsCharge)}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Delivery{order.deliveryArea ? ` (${order.deliveryArea})` : ''}</span>
                          <span>Rs. {fmt(deliveryCharge)}</span>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-gray-900">
                      Total: Rs. {fmt(order.totalAmount)}
                    </span>
                    <span className="text-xs text-gray-400 flex items-center gap-1">
                      <Clock size={12} />
                      {timeAgo(order.timestamp)}
                    </span>
                  </div>

                  {/* Phone + Payment */}
                  <p className="text-xs text-gray-400 flex items-center gap-1 h-5">
                    <Phone size={12} className="shrink-0" />
                    <span className="truncate">{order.phone && order.phone !== '' ? order.phone : 'not_provided'}</span>
                    <span
                      className={`ml-auto shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                        (order.paymentMethod || '').toLowerCase() === 'pending'
                          ? 'bg-red-50 text-red-600 border border-red-100'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {order.paymentMethod || 'By Hand'}
                    </span>
                  </p>

                  {/* Location / Table dedicated 1-line slot */}
                  <p
                    className={`text-xs flex items-center gap-1 h-4 ${
                      dineIn && order.deliveryAddress && order.deliveryAddress.toLowerCase() !== 'dine in'
                        ? 'text-brand-600 font-medium'
                        : 'text-gray-400'
                    }`}
                    title={order.deliveryAddress || ''}
                  >
                    {dineIn ? <UtensilsCrossed size={12} className="shrink-0" /> : <MapPin size={12} className="shrink-0" />}
                    <span className="truncate">
                      {dineIn
                        ? (order.deliveryAddress || 'Dine In')
                        : (order.deliveryAddress || (takeAway ? 'TakeAway' : 'No address'))}
                    </span>
                  </p>

                  {/* Notes dedicated 1-line slot */}
                  <p className="text-xs text-gray-500 italic h-4 truncate" title={order.notes || ''}>
                    {order.notes || ''}
                  </p>
                </div>

                {/* Status update & Print */}
                <div className="pt-3 border-t border-gray-100 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    {(() => {
                      const currentStatus = (order.status || 'preparing').toLowerCase();
                      const isFinal = currentStatus === 'delivered' || currentStatus === 'cancelled';

                      if (dineIn) {
                        // Dine-In status dropdown: No "On the Way" state
                        return (
                          <div
                            className="relative"
                            title={isFinal ? 'Order is completed and cannot be changed' : 'Update Dine-In order status'}
                          >
                            <select
                              value={currentStatus}
                              onChange={(e) => updateStatus(order.orderId, e.target.value)}
                              disabled={isFinal || updatingId === order.orderId}
                              className="w-full appearance-none bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors disabled:opacity-60"
                            >
                              <option
                                value="preparing"
                                disabled={currentStatus !== 'preparing'}
                                className={currentStatus !== 'preparing' ? 'text-gray-400' : 'text-gray-900'}
                              >
                                Preparing {currentStatus !== 'preparing' ? '(Cannot revert)' : ''}
                              </option>
                              <option
                                value="delivered"
                                disabled={currentStatus === 'cancelled'}
                                className={currentStatus === 'cancelled' ? 'text-gray-400' : 'text-gray-900'}
                              >
                                Served {currentStatus === 'cancelled' ? '(Order cancelled)' : ''}
                              </option>
                              <option
                                value="cancelled"
                                disabled={currentStatus !== 'preparing' && currentStatus !== 'cancelled'}
                                className={currentStatus !== 'preparing' && currentStatus !== 'cancelled' ? 'text-gray-400' : 'text-gray-900'}
                              >
                                Cancelled {currentStatus !== 'preparing' && currentStatus !== 'cancelled' ? '(Only during preparing)' : ''}
                              </option>
                            </select>
                            <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                          </div>
                        );
                      }

                      // Standard Delivery status dropdown
                      return (
                        <div
                          className="relative"
                          title={isFinal ? 'Order is in a final state and cannot be changed' : 'Change order status'}
                        >
                          <select
                            value={currentStatus}
                            onChange={(e) => updateStatus(order.orderId, e.target.value)}
                            disabled={isFinal || updatingId === order.orderId}
                            className="w-full appearance-none bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-colors disabled:opacity-60"
                          >
                            <option
                              value="preparing"
                              disabled={currentStatus !== 'preparing'}
                              className={currentStatus !== 'preparing' ? 'text-gray-400' : 'text-gray-900'}
                            >
                              Preparing {currentStatus !== 'preparing' ? '(Cannot revert)' : ''}
                            </option>
                            <option
                              value="on_the_way"
                              disabled={currentStatus === 'delivered' || currentStatus === 'cancelled'}
                              className={currentStatus === 'delivered' || currentStatus === 'cancelled' ? 'text-gray-400' : 'text-gray-900'}
                            >
                              On the Way {currentStatus === 'delivered' || currentStatus === 'cancelled' ? '(Cannot revert)' : ''}
                            </option>
                            <option
                              value="delivered"
                              disabled={currentStatus === 'cancelled'}
                              className={currentStatus === 'cancelled' ? 'text-gray-400' : 'text-gray-900'}
                            >
                              Delivered {currentStatus === 'cancelled' ? '(Order cancelled)' : ''}
                            </option>
                            <option
                              value="cancelled"
                              disabled={currentStatus !== 'preparing' && currentStatus !== 'cancelled'}
                              className={currentStatus !== 'preparing' && currentStatus !== 'cancelled' ? 'text-gray-400' : 'text-gray-900'}
                            >
                              Cancelled {currentStatus !== 'preparing' && currentStatus !== 'cancelled' ? '(Only during preparing)' : ''}
                            </option>
                          </select>
                          <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                      );
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => openEditModal(order)}
                    title="Update order"
                    aria-label={`Update order ${order.orderId}`}
                    className="shrink-0 p-2 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 transition-colors"
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeleteModal(order)}
                    title="Delete order"
                    aria-label={`Delete order ${order.orderId}`}
                    className="shrink-0 p-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintOrder(order)}
                    disabled={isPrinting}
                    title="Print receipt"
                    aria-label={`Print receipt for order ${order.orderId}`}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 text-sm font-medium transition-colors disabled:opacity-60"
                  >
                    {isPrinting && receiptOrder?.orderId === order.orderId ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Printer size={16} />
                    )}
                    <span>Print</span>
                  </button>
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
          label={`Load more (${Math.max(0, (counts[activeTab] ?? 0) - orders.length)} remaining)`}
        />
      )}
      </div>
      </div>

      {/* Create Manual Dine-In Order Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto animate-fade-in">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-500 flex items-center justify-center">
                  {newOrderType === 'phone_call' ? <Phone size={18} /> : newOrderType === 'take_away' ? <ShoppingBag size={18} /> : <UtensilsCrossed size={18} />}
                </div>
                <div>
                  <h3 className="font-bold text-lg text-gray-900 leading-tight">
                    {editingOrder ? 'Update Order' : 'Create Order'}
                  </h3>
                  {editingOrder && (
                    <p className="text-xs text-gray-400">#{editingOrder.orderId}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setIsCreateModalOpen(false)}
                disabled={submitting}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleCreateOrder} className="p-6 space-y-5">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                  {formError}
                </div>
              )}

              {/* Customer Info Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Order Type
                  </label>
                  <div className="relative">
                    <select
                      value={newOrderType}
                      onChange={(e) => {
                        const next = e.target.value;
                        setNewOrderType(next);
                        // Swap the default name only if the user hasn't typed their own.
                        if (next !== 'dine_in' && profileName === 'Dine-In Customer') setProfileName('');
                        if (next === 'dine_in' && !profileName.trim()) setProfileName('Dine-In Customer');
                        setFormError('');
                      }}
                      className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50 appearance-none pr-9"
                    >
                      <option value="dine_in">Dine In</option>
                      <option value="phone_call">On Call</option>
                      <option value="take_away">TakeAway</option>
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Order Date
                  </label>
                  <input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Order Time (Karachi)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center flex-1 border border-gray-200 rounded-xl bg-gray-50/50 px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-brand-500 focus-within:border-transparent">
                      <Clock size={15} className="text-gray-400 mr-2 shrink-0" />
                      {/* Hour input + up/down arrows */}
                      <div className="flex items-center gap-0.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          aria-label="Order hour"
                          placeholder="HH"
                          value={orderHour}
                          onChange={(e) => setOrderHour(e.target.value.replace(/\D/g, '').slice(0, 2))}
                          onBlur={() => setOrderHour((h) => normalizeHour(h))}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                              e.preventDefault();
                              const cur = Number(normalizeHour(orderHour));
                              const next = e.key === 'ArrowUp' ? (cur % 12) + 1 : ((cur + 10) % 12) + 1;
                              setOrderHour(String(next).padStart(2, '0'));
                            }
                          }}
                          className="w-7 text-center bg-transparent text-sm text-gray-900 font-medium focus:outline-none tabular-nums"
                        />
                        <div className="flex flex-col leading-none">
                          <button
                            type="button"
                            aria-label="Increase hour"
                            onClick={() => {
                              const cur = Number(normalizeHour(orderHour));
                              setOrderHour(String((cur % 12) + 1).padStart(2, '0'));
                            }}
                            className="text-gray-400 hover:text-brand-600 p-0.5"
                          >
                            <ChevronUp size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label="Decrease hour"
                            onClick={() => {
                              const cur = Number(normalizeHour(orderHour));
                              setOrderHour(String(((cur + 10) % 12) + 1).padStart(2, '0'));
                            }}
                            className="text-gray-400 hover:text-brand-600 p-0.5"
                          >
                            <ChevronDown size={12} />
                          </button>
                        </div>
                      </div>

                      <span className="mx-1 text-gray-400 font-semibold">:</span>

                      {/* Minute input + up/down arrows */}
                      <div className="flex items-center gap-0.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={2}
                          aria-label="Order minute"
                          placeholder="MM"
                          value={orderMinute}
                          onChange={(e) => setOrderMinute(e.target.value.replace(/\D/g, '').slice(0, 2))}
                          onBlur={() => setOrderMinute((m) => normalizeMinute(m))}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                              e.preventDefault();
                              const cur = Number(normalizeMinute(orderMinute));
                              const next = e.key === 'ArrowUp' ? (cur + 1) % 60 : (cur + 59) % 60;
                              setOrderMinute(String(next).padStart(2, '0'));
                            }
                          }}
                          className="w-7 text-center bg-transparent text-sm text-gray-900 font-medium focus:outline-none tabular-nums"
                        />
                        <div className="flex flex-col leading-none">
                          <button
                            type="button"
                            aria-label="Increase minute"
                            onClick={() => {
                              const cur = Number(normalizeMinute(orderMinute));
                              setOrderMinute(String((cur + 1) % 60).padStart(2, '0'));
                            }}
                            className="text-gray-400 hover:text-brand-600 p-0.5"
                          >
                            <ChevronUp size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label="Decrease minute"
                            onClick={() => {
                              const cur = Number(normalizeMinute(orderMinute));
                              setOrderMinute(String((cur + 59) % 60).padStart(2, '0'));
                            }}
                            className="text-gray-400 hover:text-brand-600 p-0.5"
                          >
                            <ChevronDown size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="flex rounded-xl border border-gray-200 bg-gray-50/50 p-0.5 shrink-0">
                      {['AM', 'PM'].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setOrderPeriod(p)}
                          className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                            orderPeriod === p
                              ? 'bg-brand-500 text-white shadow-sm'
                              : 'text-gray-600 hover:text-gray-900'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder={newOrderType === 'phone_call' ? 'Caller name' : 'e.g. Dine-In Customer or Name'}
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Phone (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={12}
                      value={phone}
                      onChange={(e) => {
                        setPhone(formatPhoneNumber(e.target.value));
                        setShowPhoneSuggestions(true);
                      }}
                      onFocus={() => {
                        if (phoneSuggestions.length > 0) setShowPhoneSuggestions(true);
                      }}
                      onBlur={() => setTimeout(() => setShowPhoneSuggestions(false), 150)}
                      placeholder="0300 1234567"
                      autoComplete="off"
                      className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                    />
                    {showPhoneSuggestions && phoneSuggestions.length > 0 && (
                      <ul className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg z-20 max-h-48 overflow-y-auto divide-y divide-gray-100">
                        {phoneSuggestions.map((c) => (
                          <li key={c.phone}>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setPhone(formatPhoneNumber(c.phone));
                                if (c.profileName) setProfileName(c.profileName);
                                setShowPhoneSuggestions(false);
                              }}
                              className="w-full px-3.5 py-2 text-left hover:bg-brand-50/60 flex items-center justify-between gap-2 transition-colors"
                            >
                              <span className="text-sm font-semibold text-gray-900 tabular-nums">{formatPhoneNumber(c.phone)}</span>
                              {c.profileName && (
                                <span className="text-xs text-gray-500 truncate">{c.profileName}</span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {newOrderType === 'phone_call' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                        Delivery Area <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <select
                          value={deliveryArea}
                          onChange={(e) => {
                            setDeliveryArea(e.target.value);
                            if (e.target.value !== 'Others') setCustomDeliveryCharge('');
                          }}
                          required
                          className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50 appearance-none pr-9"
                        >
                          <option value="">-- Select Delivery Area --</option>
                          {deliveryAreas.map((area) => (
                            <option key={area.name} value={area.name}>
                              {area.name} (Rs. {fmt(area.charge)})
                            </option>
                          ))}
                          {!deliveryAreas.some((a) => a.name.toLowerCase() === 'no dc') && (
                            <option value="No DC">No DC (Rs. 0)</option>
                          )}
                          {!deliveryAreas.some((a) => a.name.toLowerCase() === 'others') && (
                            <option value="Others">Others</option>
                          )}
                        </select>
                        <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                      </div>
                    </div>

                    {deliveryArea === 'Others' && (
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                          Delivery Charge (Rs.)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={customDeliveryCharge}
                          onChange={(e) => setCustomDeliveryCharge(e.target.value)}
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                        />
                      </div>
                    )}
                  </>
                )}

                {(newOrderType === 'phone_call' || newOrderType === 'take_away') && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                      Delivery Address (Optional)
                    </label>
                    <input
                      type="text"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="House / street (optional)"
                      className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Payment Method
                  </label>
                  <div className="relative">
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50 appearance-none pr-9"
                    >
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Notes / Instructions (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Less spicy, extra sauce"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                  />
                </div>
              </div>

              {/* Menu Item Picker Section */}
              <div className="border-t border-gray-100 pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                    Select Menu Items
                  </h4>
                  <span className="text-xs text-gray-400 font-medium">
                    {orderItems.length} item{orderItems.length !== 1 ? 's' : ''} added
                  </span>
                </div>

                <div className="bg-gray-50/80 p-3.5 rounded-xl border border-gray-200/80 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    {/* Category Selector */}
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                        Category
                      </label>
                      <select
                        value={selectedCategory}
                        onChange={(e) => {
                          setSelectedCategory(e.target.value);
                          setSelectedItemName('');
                        }}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
                      >
                        {categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Item Selector */}
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                        Item
                      </label>
                      <select
                        value={selectedItemName}
                        onChange={(e) => setSelectedItemName(e.target.value)}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
                      >
                        <option value="">-- Choose Item --</option>
                        {availableItems.map((item, idx) => (
                          <option key={item._id || `${item.category}-${item.item || item.name}-${idx}`} value={item.item || item.name}>
                            {item.item || item.name} (Rs. {fmt(item.price)})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Qty */}
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                        Qty
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          max="99"
                          value={itemQty}
                          onChange={(e) => setItemQty(Math.max(1, parseInt(e.target.value) || 1))}
                          className="w-16 px-2 py-2 border border-gray-200 rounded-lg text-xs font-semibold text-gray-900 text-center focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
                        />
                        <button
                          type="button"
                          onClick={handleAddItemToOrder}
                          disabled={!selectedItemName}
                          className="flex-1 px-3 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors shadow-2xs shrink-0"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Order Items List Preview */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                  Order Items ({orderItems.length})
                </label>

                {orderItems.length === 0 ? (
                  <div className="text-center py-8 bg-gray-50/50 rounded-xl border border-dashed border-gray-200 text-gray-400">
                    <p className="text-xs font-medium">No items added to this order yet.</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">Select a category and item above to add.</p>
                  </div>
                ) : (
                  <div className="border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
                    {orderItems.map((item, index) => (
                      <div
                        key={index}
                        className="px-4 py-2.5 flex items-center justify-between text-xs font-medium bg-white hover:bg-gray-50/50 transition-colors"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <p className="font-bold text-gray-900 truncate">{item.name}</p>
                          <p className="text-[11px] text-gray-400">Rs. {fmt(item.price)} each</p>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center gap-2">
                          <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-gray-50">
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQty(index, -1)}
                              className="px-2 py-1 text-gray-600 hover:bg-gray-200 font-bold transition-colors"
                            >
                              -
                            </button>
                            <span className="px-2.5 py-1 text-xs font-bold text-gray-900 bg-white">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQty(index, 1)}
                              className="px-2 py-1 text-gray-600 hover:bg-gray-200 font-bold transition-colors"
                            >
                              +
                            </button>
                          </div>

                          <span className="w-20 text-right font-bold text-gray-900">
                            Rs. {fmt(item.price * item.qty)}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            className="text-gray-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50 transition-colors ml-1"
                            title="Remove item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Total Summary Row */}
                    {deliveryCharge > 0 && (
                      <div className="px-4 py-2 bg-gray-50/60 flex items-center justify-between text-xs text-gray-600">
                        <span>Delivery ({deliveryArea})</span>
                        <span className="font-semibold">Rs. {fmt(deliveryCharge)}</span>
                      </div>
                    )}
                    <div className="px-4 py-3 bg-gray-50 flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                        Total Amount
                      </span>
                      <span className="text-base font-extrabold text-brand-600">
                        Rs. {fmt(orderTotal)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {editingOrder && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                      Status
                    </label>
                    <div className="relative">
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                        className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50 appearance-none pr-9"
                      >
                        <option value="preparing">Preparing</option>
                        {newOrderType !== 'dine_in' && <option value="on_the_way">On the Way</option>}
                        <option value="delivered">{newOrderType === 'dine_in' ? 'Served' : 'Delivered'}</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    </div>
                  </div>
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
                        placeholder="Enter login password"
                        autoComplete="current-password"
                        className="w-full pl-9 pr-3.5 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-gray-50/50"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Modal Actions */}
              <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateModalOpen(false);
                    setEditingOrder(null);
                    setEditPassword('');
                  }}
                  disabled={submitting}
                  className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                {editingOrder ? (
                  <button
                    type="submit"
                    disabled={submitting || orderItems.length === 0}
                    className="flex items-center gap-2 px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin-slow" />
                        <span>Updating...</span>
                      </>
                    ) : (
                      <>
                        <Pencil size={16} />
                        <span>Update Order</span>
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="submit"
                      onClick={() => setPrintOnCreate(false)}
                      disabled={submitting || orderItems.length === 0}
                      className="flex items-center gap-2 px-4 py-2.5 border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50"
                    >
                      {submitting && !printOnCreate ? (
                        <>
                          <Loader2 size={16} className="animate-spin-slow" />
                          <span>Creating...</span>
                        </>
                      ) : (
                        <>
                          <Plus size={16} />
                          <span>Create Order</span>
                        </>
                      )}
                    </button>
                    <button
                      type="submit"
                      onClick={() => setPrintOnCreate(true)}
                      disabled={submitting || isPrinting || orderItems.length === 0}
                      className="flex items-center gap-2 px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50"
                    >
                      {submitting && printOnCreate ? (
                        <>
                          <Loader2 size={16} className="animate-spin-slow" />
                          <span>Creating...</span>
                        </>
                      ) : (
                        <>
                          <Printer size={16} />
                          <span>Create &amp; Print</span>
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

      {/* 2-Step Delete Order Confirmation Modal */}
      {orderToDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md animate-fade-in">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-gray-900 leading-tight">Delete Order</h3>
                  <p className="text-xs text-gray-400">#{orderToDelete.orderId}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deleting && setOrderToDelete(null)}
                disabled={deleting}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmDeleteOrder} className="p-6 space-y-4">
              <div className="rounded-xl bg-red-50/70 border border-red-100 p-3.5 text-xs text-red-900 space-y-1">
                <p className="font-semibold">This will permanently remove the order from the database.</p>
                <p className="text-red-700">
                  {orderToDelete.profileName || orderToDelete.phone || 'Customer'} · Rs. {fmt(orderToDelete.totalAmount)}
                </p>
              </div>

              {deleteError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                  {deleteError}
                </div>
              )}

              <div>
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

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOrderToDelete(null)}
                  disabled={deleting}
                  className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting || !deletePassword}
                  className="flex items-center gap-2 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50"
                >
                  {deleting ? (
                    <>
                      <Loader2 size={16} className="animate-spin-slow" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      <span>Delete Order</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {printError && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium border bg-red-50 text-red-800 border-red-200 animate-fade-in"
        >
          {printError}
        </div>
      )}

      <OrderReceipt order={receiptOrder} />
    </div>
  );
}
