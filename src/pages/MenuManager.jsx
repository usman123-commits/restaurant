import { useState, useRef } from 'react';
import { UtensilsCrossed, Plus, X, ChevronDown, ChevronRight, Pencil, Check, Search, Trash2, Loader2, ImagePlus, Upload, Info } from 'lucide-react';
import { useStaleData, invalidateCache } from '../hooks/useStaleData';

import { MenuSkeleton } from '../components/Skeleton';

const RECOMMENDED_IMAGE_HINT = 'Best size: 800 × 800 px (1:1 square) · JPG, PNG or WebP · Max 5 MB';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function uploadToCloudinary(file) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image is larger than 5 MB. Please choose a smaller file.');
  }

  const signRes = await fetch('/api/menu/cloudinary-sign', {
    method: 'POST',
    credentials: 'include',
  });
  const signData = await signRes.json();
  if (!signRes.ok) {
    throw new Error(signData.error || 'Failed to prepare Cloudinary upload.');
  }

  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signData.apiKey);
  form.append('timestamp', String(signData.timestamp));
  form.append('signature', signData.signature);
  form.append('folder', signData.folder);

  const upRes = await fetch(`https://api.cloudinary.com/v1_1/${signData.cloudName}/image/upload`, {
    method: 'POST',
    body: form,
  });
  const upData = await upRes.json();
  if (!upRes.ok || !upData.secure_url) {
    throw new Error(upData.error?.message || 'Cloudinary upload failed.');
  }
  return upData.secure_url;
}
function fmt(n) {
  if (n == null || n === '') return '0';
  const num = Number(String(n).replace(/[^0-9.\-]/g, ''));
  return isNaN(num) ? '0' : num.toLocaleString('en-PK');
}

function Spinner({ size = 16, className = '' }) {
  return <Loader2 size={size} className={`animate-spin-slow ${className}`} />;
}

const MENU_URL = '/api/menu';

export default function MenuManager() {
  const [showAdd, setShowAdd] = useState(false);
  const [editIdx, setEditIdx] = useState(null); // holds MongoDB _id string
  const [editData, setEditData] = useState({});
  const [newItem, setNewItem] = useState({ category: '', item: '', price: '', description: '', available: 'TRUE', image_url: '' });
  const [collapsed, setCollapsed] = useState({});
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [togglingIdx, setTogglingIdx] = useState(null); // holds MongoDB _id string
  const [deletingIdx, setDeletingIdx] = useState(null); // holds MongoDB _id string

  // Image preview & Cloudinary upload/delete modals
  const [previewItem, setPreviewItem] = useState(null);
  const [previewDims, setPreviewDims] = useState(null);
  const [imageModalTarget, setImageModalTarget] = useState(null); // { mode: 'item', item } | { mode: 'new' }
  const [pendingFile, setPendingFile] = useState(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState('');
  const [pendingDims, setPendingDims] = useState(null);
  const [imageError, setImageError] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const fileInputRef = useRef(null);

  const { data: rawItems, revalidating, revalidate } = useStaleData(MENU_URL, {
    transform: (d) => (Array.isArray(d) ? d : []),
  });

  const items = rawItems ?? [];

  // Convenience: invalidate cache then revalidate
  const fetchMenu = () => {
    invalidateCache(MENU_URL);
    revalidate();
  };

  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))];

  const isAvail = (val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') return val.toUpperCase() === 'TRUE' || val === '1' || val.toLowerCase() === 'yes';
    return Boolean(val);
  };

  // id = MongoDB _id string
  const toggleAvailable = async (id, current) => {
    setTogglingIdx(id);
    try {
      await fetch(`/api/menu/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ available: !current }),
      });
      fetchMenu();
    } catch { /* silent */ }
    setTogglingIdx(null);
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      await fetch(`/api/menu/${editIdx}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(editData),
      });
      setEditIdx(null);
      setEditData({});
      fetchMenu();
    } catch { /* silent */ }
    setSaving(false);
  };

  const addItem = async (payload) => {
    const data = payload || newItem;
    const cat = data.category === '__new__' ? (data._newCategory || '') : data.category;
    if (!data.item || !cat) return;
    const body = { category: cat, item: data.item, price: data.price, description: data.description, available: data.available || 'TRUE', image_url: data.image_url || '' };
    setSaving(true);
    try {
      await fetch('/api/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
      setNewItem({ category: '', item: '', price: '', description: '', available: 'TRUE', image_url: '' });
      setShowAdd(false);
      fetchMenu();
    } catch { /* silent */ }
    setSaving(false);
  };

  // id = MongoDB _id string
  const deleteItem = async (id) => {
    setDeletingIdx(id);
    try {
      await fetch(`/api/menu/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      setDeleteConfirm(null);
      fetchMenu();
    } catch { /* silent */ }
    setDeletingIdx(null);
  };

  const closeUploadModal = () => {
    if (imageBusy) return;
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setImageModalTarget(null);
    setPendingFile(null);
    setPendingPreviewUrl('');
    setPendingDims(null);
    setImageError('');
  };

  const openUploadModal = (target) => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPreviewItem(null);
    setPreviewDims(null);
    setPendingFile(null);
    setPendingPreviewUrl('');
    setPendingDims(null);
    setImageError('');
    setImageModalTarget(target);
  };

  const handleFilePicked = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError('');
    if (!file.type.startsWith('image/')) {
      setImageError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError('Image is larger than 5 MB. Please choose a smaller file.');
      return;
    }
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    const objectUrl = URL.createObjectURL(file);
    setPendingFile(file);
    setPendingPreviewUrl(objectUrl);
    setPendingDims(null);
  };

  const handleUploadImage = async () => {
    if (!pendingFile || !imageModalTarget) return;
    setImageBusy(true);
    setImageError('');
    try {
      const secureUrl = await uploadToCloudinary(pendingFile);
      if (imageModalTarget.mode === 'new') {
        setNewItem((prev) => ({ ...prev, image_url: secureUrl }));
      } else {
        const res = await fetch(`/api/menu/${imageModalTarget.item._id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ image_url: secureUrl }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Failed to save image URL.');
        }
        fetchMenu();
      }
      closeUploadModal();
    } catch (err) {
      setImageError(err.message || 'Upload failed. Please try again.');
    } finally {
      setImageBusy(false);
    }
  };

  const handleDeleteItemImage = async (item) => {
    if (!item?._id) return;
    setImageBusy(true);
    setImageError('');
    try {
      const res = await fetch(`/api/menu/${item._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ image_url: '' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to remove image.');
      }
      setPreviewItem(null);
      setPreviewDims(null);
      if (imageModalTarget?.mode === 'item') closeUploadModal();
      fetchMenu();
    } catch (err) {
      setImageError(err.message || 'Failed to remove image.');
    } finally {
      setImageBusy(false);
    }
  };

  const toggleCategory = (cat) => {
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const searchFiltered = items.filter((item) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (item.category || '').toLowerCase().includes(q) ||
      (item.item || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q) ||
      (item.price || '').toString().includes(q)
    );
  });

  const grouped = searchFiltered.reduce((acc, item) => {
    const cat = item.category || 'Uncategorized';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  // Only block on absolute first load (no stale data yet)
  if (!rawItems && revalidating) {
    return <MenuSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-2xl font-bold text-gray-900">Menu</h2>
          {revalidating && (
            <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse" title="Refreshing..." />
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search menu..."
              className="pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm w-52 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
          </div>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="flex items-center gap-2 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-sm font-medium transition-colors"
          >
            {showAdd ? <X size={16} /> : <Plus size={16} />}
            {showAdd ? 'Cancel' : 'Add Item'}
          </button>
        </div>
      </div>

      {/* Total Items Card */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 flex items-center justify-between w-full">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Total Items</span>
          <p className="text-3xl font-black text-gray-900">{items.length}</p>
          <p className="text-xs text-gray-400">
            <span className="text-emerald-600 font-semibold">{items.filter((i) => isAvail(i.available)).length} available</span>
            {' · '}
            <span className="text-red-400 font-semibold">{items.filter((i) => !isAvail(i.available)).length} off menu</span>
            {' · '}
            <span className="font-medium">{categories.length} categories</span>
          </p>
        </div>
        <div className="w-12 h-12 rounded-xl bg-brand-50 text-brand-500 flex items-center justify-center shrink-0">
          <UtensilsCrossed size={22} />
        </div>
      </div>


      {showAdd && (
        <div className="bg-white rounded-xl shadow-sm p-5 animate-fade-in">
          <h3 className="font-semibold text-gray-900 mb-4">New Menu Item</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <select
                value={newItem.category}
                onChange={(e) => setNewItem({ ...newItem, category: e.target.value })}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 appearance-none bg-white"
              >
                <option value="">Select category</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value="__new__">+ New category</option>
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
            {newItem.category === '__new__' && (
              <input
                placeholder="New category name"
                value={newItem._newCategory || ''}
                onChange={(e) => setNewItem({ ...newItem, _newCategory: e.target.value })}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                autoFocus
              />
            )}
            <input
              placeholder="Item name"
              value={newItem.item}
              onChange={(e) => setNewItem({ ...newItem, item: e.target.value })}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <input
              placeholder="Price"
              type="number"
              value={newItem.price}
              onChange={(e) => setNewItem({ ...newItem, price: e.target.value })}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
            <input
              placeholder="Description (optional)"
              value={newItem.description}
              onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {newItem.image_url ? (
              <div className="flex items-center gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5">
                <img
                  src={newItem.image_url}
                  alt="New item"
                  className="w-9 h-9 rounded-md object-cover border border-gray-200"
                />
                <span className="text-xs text-gray-600 font-medium">Image attached</span>
                <button
                  type="button"
                  onClick={() => openUploadModal({ mode: 'new' })}
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={() => setNewItem((prev) => ({ ...prev, image_url: '' }))}
                  className="text-xs font-semibold text-red-500 hover:underline"
                >
                  Remove
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openUploadModal({ mode: 'new' })}
                className="inline-flex items-center gap-2 px-3 py-2 border border-dashed border-gray-300 hover:border-brand-400 hover:bg-brand-50/40 rounded-lg text-xs font-medium text-gray-600 transition-colors"
              >
                <ImagePlus size={15} className="text-brand-500" />
                <span>Add Image (Optional)</span>
              </button>
            )}
            <span className="text-[11px] text-gray-400">{RECOMMENDED_IMAGE_HINT}</span>
          </div>
          <button
            onClick={() => addItem(newItem)}
            disabled={saving || !newItem.item || (!newItem.category || (newItem.category === '__new__' && !newItem._newCategory))}
            className="mt-4 flex items-center gap-2 px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? (
              <>
                <Spinner size={14} className="text-white" />
                Adding...
              </>
            ) : (
              <>
                <Plus size={14} />
                Add Item
              </>
            )}
          </button>
        </div>
      )}

      {/* Menu table grouped by category */}
      {Object.keys(grouped).length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <UtensilsCrossed size={48} className="mx-auto mb-3 opacity-40" />
          <p>{search ? 'No items match your search' : 'No menu items yet'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {Object.entries(grouped).map(([category, catItems]) => (
            <div key={category} className="bg-white rounded-xl shadow-sm overflow-hidden">
              <button
                onClick={() => toggleCategory(category)}
                className="w-full flex items-center gap-2 px-5 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
              >
                {collapsed[category] ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <span className="font-semibold text-gray-700">{category}</span>
                <span className="text-xs text-gray-400 ml-2">({catItems.length} items)</span>
              </button>

              {!collapsed[category] && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-left text-gray-500">
                        <th className="px-5 py-2.5 font-medium">Item</th>
                        <th className="px-5 py-2.5 font-medium">Price</th>
                        <th className="px-5 py-2.5 font-medium hidden sm:table-cell">Description</th>
                        <th className="px-5 py-2.5 font-medium text-center">Available</th>
                        <th className="px-5 py-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {catItems.map((item) => {
                        const id = item._id;
                        const isEditing = editIdx === id;
                        const avail = isAvail(item.available);
                        const isToggling = togglingIdx === id;

                        return (
                          <tr key={id} className={`transition-colors ${isEditing ? 'bg-brand-50/30' : 'hover:bg-gray-50'}`}>
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3">
                                {item.image_url ? (
                                  <button
                                    type="button"
                                    onClick={() => { setPreviewDims(null); setPreviewItem(item); }}
                                    title="Click to preview exact image"
                                    className="w-10 h-10 rounded-lg overflow-hidden border border-gray-200 hover:ring-2 hover:ring-brand-400 transition-all shrink-0 bg-gray-50"
                                  >
                                    <img
                                      src={item.image_url}
                                      alt={item.item}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openUploadModal({ mode: 'item', item })}
                                    title={`Upload image (${RECOMMENDED_IMAGE_HINT})`}
                                    className="w-10 h-10 rounded-lg border border-dashed border-gray-300 hover:border-brand-400 hover:bg-brand-50/40 text-gray-400 hover:text-brand-500 flex items-center justify-center transition-colors shrink-0"
                                  >
                                    <ImagePlus size={16} />
                                  </button>
                                )}
                                <div className="min-w-0 flex-1">
                                  {isEditing ? (
                                    <input
                                      value={editData.item || ''}
                                      onChange={(e) => setEditData({ ...editData, item: e.target.value })}
                                      className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full focus:outline-none focus:ring-2 focus:ring-brand-500"
                                    />
                                  ) : (
                                    <span className="text-gray-900 font-medium block truncate">{item.item}</span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3">
                              {isEditing ? (
                                <input
                                  type="number"
                                  value={editData.price || ''}
                                  onChange={(e) => setEditData({ ...editData, price: e.target.value })}
                                  className="border border-gray-300 rounded px-2 py-1.5 text-sm w-24 focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                              ) : (
                                <span className="text-gray-600">Rs. {fmt(item.price)}</span>
                              )}
                            </td>
                            <td className="px-5 py-3 hidden sm:table-cell">
                              {isEditing ? (
                                <input
                                  value={editData.description || ''}
                                  onChange={(e) => setEditData({ ...editData, description: e.target.value })}
                                  className="border border-gray-300 rounded px-2 py-1.5 text-sm w-full focus:outline-none focus:ring-2 focus:ring-brand-500"
                                />
                              ) : (
                                <span className="text-gray-500 truncate block max-w-xs">
                                  {item.description || '-'}
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-center">
                              {isToggling ? (
                                <div className="flex justify-center">
                                  <Spinner size={16} className="text-brand-500" />
                                </div>
                              ) : (
                                <button
                                  onClick={() => toggleAvailable(id, avail)}
                                  className={`relative w-11 h-6 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-1 ${
                                    avail ? 'bg-green-500' : 'bg-gray-300'
                                  }`}
                                >
                                  <span
                                    className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ${
                                      avail ? 'translate-x-5' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right">
                              {isEditing ? (
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    onClick={saveEdit}
                                    disabled={saving}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-green-500 hover:bg-green-600 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                                  >
                                    {saving ? (
                                      <>
                                        <Spinner size={12} className="text-white" />
                                        Saving...
                                      </>
                                    ) : (
                                      <>
                                        <Check size={12} />
                                        Done
                                      </>
                                    )}
                                  </button>
                                  <button
                                    onClick={() => { setEditIdx(null); setEditData({}); }}
                                    disabled={saving}
                                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg text-xs font-medium transition-colors"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    onClick={() => openUploadModal({ mode: 'item', item })}
                                    className="p-1.5 text-gray-400 hover:text-brand-500 hover:bg-brand-50 rounded transition-colors"
                                    title={item.image_url ? 'Update image' : 'Upload image'}
                                  >
                                    <ImagePlus size={16} />
                                  </button>
                                  <button
                                    onClick={() => {
                                      setEditIdx(id);
                                      setEditData({
                                        category: item.category || '',
                                        item: item.item || '',
                                        price: item.price || '',
                                        description: item.description || '',
                                      });
                                    }}
                                    className="p-1.5 text-gray-400 hover:text-brand-500 hover:bg-brand-50 rounded transition-colors"
                                    title="Edit"
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  {deleteConfirm === id ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        onClick={() => deleteItem(id)}
                                        disabled={deletingIdx === id}
                                        className="flex items-center gap-1 text-xs px-2 py-1 bg-red-500 text-white rounded hover:bg-red-600 disabled:opacity-50"
                                      >
                                        {deletingIdx === id ? (
                                          <Spinner size={10} className="text-white" />
                                        ) : null}
                                        Delete
                                      </button>
                                      <button
                                        onClick={() => setDeleteConfirm(null)}
                                        className="text-xs px-2 py-1 bg-gray-200 text-gray-600 rounded hover:bg-gray-300"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => setDeleteConfirm(id)}
                                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                                      title="Delete"
                                    >
                                      <Trash2 size={16} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Exact-Size Image Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
          onClick={() => { setPreviewItem(null); setPreviewDims(null); }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-[95vw] max-h-[92vh] flex flex-col overflow-hidden animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-gray-100">
              <div className="min-w-0">
                <h3 className="font-bold text-gray-900 truncate">{previewItem.item}</h3>
                <p className="text-xs text-gray-400">
                  {previewDims
                    ? `Exact size: ${previewDims.width} × ${previewDims.height} px`
                    : 'Loading image dimensions...'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setPreviewItem(null); setPreviewDims(null); }}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 bg-gray-100/80 overflow-auto flex items-center justify-center">
              <img
                src={previewItem.image_url}
                alt={previewItem.item}
                onLoad={(e) => setPreviewDims({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                })}
                className="w-auto h-auto max-w-[88vw] max-h-[70vh] rounded-lg shadow-sm"
              />
            </div>

            {imageError && (
              <div className="mx-5 mt-3 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg">
                {imageError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 bg-white">
              <button
                type="button"
                onClick={() => handleDeleteItemImage(previewItem)}
                disabled={imageBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {imageBusy ? <Spinner size={14} /> : <Trash2 size={14} />}
                <span>Delete Image</span>
              </button>
              <button
                type="button"
                onClick={() => openUploadModal({ mode: 'item', item: previewItem })}
                disabled={imageBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Upload size={14} />
                <span>Update Image</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload / Update Image Modal (Cloudinary + Best Size Prompt) */}
      {imageModalTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md animate-fade-in overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-500 flex items-center justify-center shrink-0">
                  <ImagePlus size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-gray-900 truncate">
                    {imageModalTarget.mode === 'new'
                      ? 'Upload Item Image'
                      : imageModalTarget.item.image_url
                        ? 'Update Item Image'
                        : 'Upload Item Image'}
                  </h3>
                  {imageModalTarget.mode === 'item' && (
                    <p className="text-xs text-gray-400 truncate">{imageModalTarget.item.item}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeUploadModal}
                disabled={imageBusy}
                className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Best size prompt */}
              <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-900">
                <Info size={15} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <p className="font-semibold">Recommended Image Size</p>
                  <p className="text-amber-800 mt-0.5">{RECOMMENDED_IMAGE_HINT}</p>
                </div>
              </div>

              {imageError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
                  {imageError}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                onChange={handleFilePicked}
                className="hidden"
              />

              {pendingPreviewUrl ? (
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 flex flex-col items-center gap-2">
                  <img
                    src={pendingPreviewUrl}
                    alt="Selected preview"
                    onLoad={(e) => setPendingDims({
                      width: e.currentTarget.naturalWidth,
                      height: e.currentTarget.naturalHeight,
                    })}
                    className="max-h-56 w-auto rounded-lg object-contain border border-gray-200 bg-white"
                  />
                  <div className="flex items-center justify-between w-full text-xs text-gray-500 pt-1">
                    <span className="truncate">{pendingFile?.name}</span>
                    {pendingDims && (
                      <span className="shrink-0 font-semibold text-gray-700">
                        {pendingDims.width} × {pendingDims.height} px
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={imageBusy}
                    className="text-xs font-semibold text-brand-600 hover:underline"
                  >
                    Choose a different file
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={imageBusy}
                  className="w-full py-10 px-4 rounded-xl border-2 border-dashed border-gray-300 hover:border-brand-400 hover:bg-brand-50/30 flex flex-col items-center justify-center gap-2 text-gray-500 transition-colors"
                >
                  <Upload size={24} className="text-brand-500" />
                  <span className="text-sm font-semibold text-gray-700">Click to select an image</span>
                  <span className="text-xs text-gray-400">Uploads to Cloudinary</span>
                </button>
              )}

              <div className="pt-2 flex items-center justify-between gap-3">
                {imageModalTarget.mode === 'item' && imageModalTarget.item.image_url ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteItemImage(imageModalTarget.item)}
                    disabled={imageBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                ) : <span />}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeUploadModal}
                    disabled={imageBusy}
                    className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleUploadImage}
                    disabled={imageBusy || !pendingFile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm disabled:opacity-50"
                  >
                    {imageBusy ? (
                      <>
                        <Loader2 size={16} className="animate-spin-slow" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Upload size={16} />
                        <span>Upload &amp; Save</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
