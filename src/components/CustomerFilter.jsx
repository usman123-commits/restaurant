import { useState, useEffect } from 'react';
import { Search, User, X } from 'lucide-react';

function formatPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
  d = d.slice(0, 11);
  return d.length > 4 ? `${d.slice(0, 4)} ${d.slice(4)}` : d;
}

export default function CustomerFilter({ value, onChange }) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (value) {
      setSuggestions([]);
      return undefined;
    }
    const q = query.trim();
    if (!q) {
      setSuggestions([]);
      return undefined;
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
        setSuggestions(Array.isArray(json.customers) ? json.customers : []);
      } catch {
        // aborted or network error
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, value]);

  if (value) {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-brand-50 border border-brand-200 text-xs font-semibold text-brand-700 max-w-[240px]">
        <User size={13} className="shrink-0" />
        <span className="truncate">
          {value.profileName ? `${value.profileName} · ${formatPhone(value.phone)}` : formatPhone(value.phone)}
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setQuery('');
            setSuggestions([]);
          }}
          title="Clear customer filter"
          aria-label="Clear customer filter"
          className="text-brand-500 hover:text-brand-700 p-0.5 rounded hover:bg-brand-100 shrink-0"
        >
          <X size={12} />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Filter customer..."
        aria-label="Filter by customer name or phone"
        autoComplete="off"
        className="w-40 sm:w-44 pl-7 pr-2.5 py-1.5 bg-white border border-gray-200 rounded-xl text-xs text-gray-800 placeholder:text-gray-400 shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute right-0 top-full mt-1 w-64 bg-white border border-gray-200 rounded-xl shadow-lg z-30 max-h-52 overflow-y-auto divide-y divide-gray-100">
          {suggestions.map((c) => (
            <li key={c.phone}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(c);
                  setQuery('');
                  setOpen(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-brand-50/60 flex items-center justify-between gap-2 transition-colors"
              >
                <span className="text-xs font-semibold text-gray-900 truncate">
                  {c.profileName || formatPhone(c.phone)}
                </span>
                <span className="text-[11px] text-gray-500 tabular-nums shrink-0">
                  {formatPhone(c.phone)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
