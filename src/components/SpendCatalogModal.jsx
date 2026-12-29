import { useState } from 'react';
import { X, Plus, Pencil, Trash2, Check, ChevronDown, ChevronRight, FolderCog, Loader2 } from 'lucide-react';

export default function SpendCatalogModal({ open, onClose, categories, onCatalogChanged }) {
  const [newCatName, setNewCatName] = useState('');
  const [expanded, setExpanded] = useState({});
  const [editingCatId, setEditingCatId] = useState(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState(null);

  const [newItemByCat, setNewItemByCat] = useState({});
  const [editingItem, setEditingItem] = useState(null); // { catId, itemId, name, defaultPrice }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const callApi = async (url, method, body) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        credentials: 'include',
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Request failed');
        return false;
      }
      await onCatalogChanged();
      return true;
    } catch {
      setError('Network error. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const ok = await callApi('/api/spend/catalog/categories', 'POST', { name: newCatName.trim() });
    if (ok) setNewCatName('');
  };

  const handleSaveCategory = async (id) => {
    if (!editingCatName.trim()) return;
    const ok = await callApi(`/api/spend/catalog/categories/${id}`, 'PATCH', { name: editingCatName.trim() });
    if (ok) {
      setEditingCatId(null);
      setEditingCatName('');
    }
  };

  const handleDeleteCategory = async (id) => {
    const ok = await callApi(`/api/spend/catalog/categories/${id}`, 'DELETE');
    if (ok) setConfirmDeleteCatId(null);
  };

  const handleAddItem = async (catId) => {
    const draft = newItemByCat[catId] || {};
    if (!String(draft.name || '').trim()) return;
    const ok = await callApi(`/api/spend/catalog/categories/${catId}/items`, 'POST', {
      name: draft.name.trim(),
      defaultPrice: Number(draft.defaultPrice) || 0,
    });
    if (ok) setNewItemByCat((prev) => ({ ...prev, [catId]: { name: '', defaultPrice: '' } }));
  };

  const handleSaveItem = async () => {
    if (!editingItem || !String(editingItem.name || '').trim()) return;
    const ok = await callApi(
      `/api/spend/catalog/categories/${editingItem.catId}/items/${editingItem.itemId}`,
      'PATCH',
      { name: editingItem.name.trim(), defaultPrice: Number(editingItem.defaultPrice) || 0 }
    );
    if (ok) setEditingItem(null);
  };

  const handleDeleteItem = async (catId, itemId) => {
    await callApi(`/api/spend/catalog/categories/${catId}/items/${itemId}`, 'DELETE');
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-500 flex items-center justify-center">
              <FolderCog size={18} />
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-900 leading-tight">Manage Spend Categories &amp; Items</h3>
              <p className="text-xs text-gray-400">Add, rename, or delete categories and predefined expense items</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium">
              {error}
            </div>
          )}

          {/* Add Category */}
          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="New category name (e.g. Dairy & Bakery)"
              className="flex-1 px-3.5 py-2 border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-gray-50/50"
            />
            <button
              type="submit"
              disabled={busy || !newCatName.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 shrink-0"
            >
              {busy ? <Loader2 size={15} className="animate-spin-slow" /> : <Plus size={15} />}
              <span>Add Category</span>
            </button>
          </form>

          {/* Categories List */}
          <div className="space-y-2.5">
            {categories.map((cat) => {
              const isOpen = expanded[cat._id] !== false; // expanded by default
              const isEditingCat = editingCatId === cat._id;
              const draft = newItemByCat[cat._id] || { name: '', defaultPrice: '' };
              const items = Array.isArray(cat.items) ? cat.items : [];

              return (
                <div key={cat._id} className="border border-gray-200 rounded-xl overflow-hidden bg-white">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-gray-50/80 border-b border-gray-100">
                    {isEditingCat ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={editingCatName}
                          onChange={(e) => setEditingCatName(e.target.value)}
                          className="flex-1 px-2.5 py-1 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveCategory(cat._id)}
                          disabled={busy}
                          className="p-1.5 rounded-lg bg-green-500 text-white hover:bg-green-600"
                          title="Save"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEditingCatId(null); setEditingCatName(''); }}
                          className="p-1.5 rounded-lg bg-gray-200 text-gray-600 hover:bg-gray-300"
                          title="Cancel"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setExpanded((prev) => ({ ...prev, [cat._id]: !isOpen }))}
                          className="flex items-center gap-2 text-sm font-semibold text-gray-800 hover:text-gray-900 min-w-0"
                        >
                          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          <span className="truncate">{cat.name}</span>
                          <span className="text-xs font-normal text-gray-400">({items.length} items)</span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => { setEditingCatId(cat._id); setEditingCatName(cat.name); }}
                            className="p-1.5 text-gray-400 hover:text-brand-600 hover:bg-brand-50 rounded-lg transition-colors"
                            title="Rename category"
                          >
                            <Pencil size={14} />
                          </button>
                          {confirmDeleteCatId === cat._id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(cat._id)}
                                disabled={busy}
                                className="px-2 py-1 text-xs font-semibold bg-red-500 text-white rounded-lg hover:bg-red-600"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCatId(null)}
                                className="px-2 py-1 text-xs bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCatId(cat._id)}
                              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Delete category"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {isOpen && (
                    <div className="p-3 space-y-2">
                      {items.length > 0 ? (
                        <ul className="divide-y divide-gray-100">
                          {items.map((it) => {
                            const isEdItem = editingItem?.itemId === it._id && editingItem?.catId === cat._id;
                            return (
                              <li key={it._id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                {isEdItem ? (
                                  <div className="flex items-center gap-2 flex-1">
                                    <input
                                      type="text"
                                      value={editingItem.name}
                                      onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })}
                                      className="flex-1 px-2.5 py-1 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                                      placeholder="Item name"
                                    />
                                    <input
                                      type="number"
                                      min="0"
                                      value={editingItem.defaultPrice}
                                      onChange={(e) => setEditingItem({ ...editingItem, defaultPrice: e.target.value })}
                                      className="w-24 px-2 py-1 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                                      placeholder="Rs. (opt)"
                                    />
                                    <button
                                      type="button"
                                      onClick={handleSaveItem}
                                      disabled={busy}
                                      className="p-1 rounded bg-green-500 text-white hover:bg-green-600"
                                    >
                                      <Check size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingItem(null)}
                                      className="p-1 rounded bg-gray-200 text-gray-600 hover:bg-gray-300"
                                    >
                                      <X size={13} />
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-medium text-gray-800 truncate">{it.name}</span>
                                      {Number(it.defaultPrice) > 0 && (
                                        <span className="text-[11px] text-gray-400 tabular-nums">
                                          · Rs. {Number(it.defaultPrice).toLocaleString()}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setEditingItem({
                                          catId: cat._id,
                                          itemId: it._id,
                                          name: it.name,
                                          defaultPrice: it.defaultPrice || '',
                                        })}
                                        className="p-1 text-gray-400 hover:text-brand-600 rounded hover:bg-brand-50"
                                        title="Edit item"
                                      >
                                        <Pencil size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteItem(cat._id, it._id)}
                                        disabled={busy}
                                        className="p-1 text-gray-400 hover:text-red-500 rounded hover:bg-red-50"
                                        title="Delete item"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="text-xs text-gray-400 italic px-1">No predefined items in this category yet.</p>
                      )}

                      {/* Add Item Row */}
                      <div className="pt-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={draft.name || ''}
                          onChange={(e) => setNewItemByCat((prev) => ({
                            ...prev,
                            [cat._id]: { ...draft, name: e.target.value },
                          }))}
                          placeholder={`Add item to ${cat.name}...`}
                          className="flex-1 px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-gray-50/60"
                        />
                        <input
                          type="number"
                          min="0"
                          value={draft.defaultPrice || ''}
                          onChange={(e) => setNewItemByCat((prev) => ({
                            ...prev,
                            [cat._id]: { ...draft, defaultPrice: e.target.value },
                          }))}
                          placeholder="Default Rs."
                          className="w-24 px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 bg-gray-50/60"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddItem(cat._id)}
                          disabled={busy || !String(draft.name || '').trim()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 shrink-0"
                        >
                          <Plus size={13} />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-gray-100 flex justify-end bg-gray-50/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-sm font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
