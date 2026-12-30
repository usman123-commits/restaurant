import { useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  MessageSquare,
  UtensilsCrossed,
  PhoneForwarded,
  Wallet,
  Settings,
  LogOut,
  X,
  PanelLeft,
} from 'lucide-react';

const links = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/orders', label: 'Orders', icon: ShoppingBag },
  { to: '/conversations', label: 'Conversations', icon: MessageSquare },
  { to: '/menu', label: 'Menu', icon: UtensilsCrossed },
  { to: '/handoffs', label: 'Handoffs', icon: PhoneForwarded },
  { to: '/spend', label: 'Spend', icon: Wallet },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function ToggleTooltip() {
  return (
    <span className="pointer-events-none opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 transition-all duration-150 absolute left-full top-1/2 -translate-y-1/2 ml-2.5 z-[60] whitespace-nowrap inline-flex items-center gap-2 rounded-full bg-gray-950 text-white text-xs font-medium pl-3 pr-2 py-1.5 shadow-xl border border-white/10">
      <span>Toggle sidebar</span>
      <kbd className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-gray-200 tracking-tight font-sans">
        Ctrl+Shift+S
      </kbd>
    </span>
  );
}

export default function Sidebar({ open, onClose, onLogout, collapsed = false, onToggleCollapse, restaurantName }) {
  const brandTitle = restaurantName || 'OTTO';
  const brandInitial = brandTitle.charAt(0).toUpperCase() || 'O';
  useEffect(() => {
    if (!onToggleCollapse) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onToggleCollapse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onToggleCollapse]);

  return (
    <>
      {/* Overlay for mobile */}
      {open && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed top-0 left-0 h-full w-64 ${
          collapsed ? 'lg:w-20' : 'lg:w-64'
        } bg-gray-900 text-white flex flex-col z-50 transition-all duration-300 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        {/* Logo / Collapsed Toggle */}
        <div className={`flex items-center ${collapsed ? 'lg:justify-center lg:px-3' : 'justify-between px-6'} py-5 border-b border-gray-800`}>
          {collapsed && onToggleCollapse ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Toggle sidebar"
              className="hidden lg:flex relative group w-10 h-10 rounded-full items-center justify-center hover:bg-gray-800 transition-colors cursor-pointer"
            >
              <span className="w-9 h-9 rounded-lg bg-brand-500 flex items-center justify-center text-white font-bold text-lg transition-all duration-200 group-hover:opacity-0 group-hover:scale-75">
                {brandInitial}
              </span>
              <PanelLeft
                size={19}
                className="absolute text-gray-200 opacity-0 scale-75 transition-all duration-200 group-hover:opacity-100 group-hover:scale-100"
              />
              <ToggleTooltip />
            </button>
          ) : null}

          <div className={`flex items-center gap-3 min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
            <div className="w-9 h-9 rounded-lg bg-brand-500 flex items-center justify-center text-white font-bold text-lg shrink-0">
              {brandInitial}
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-lg leading-tight truncate">{brandTitle}</h1>
              <p className="text-xs text-gray-400">Restaurant Dashboard</p>
            </div>
          </div>

          <button onClick={onClose} className="lg:hidden text-gray-400 hover:text-white">
            <X size={20} />
          </button>

          {onToggleCollapse && !collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Toggle sidebar"
              className="hidden lg:flex relative group w-9 h-9 rounded-full items-center justify-center text-gray-400 hover:text-white hover:bg-gray-800 transition-colors cursor-pointer"
            >
              <PanelLeft size={18} />
              <ToggleTooltip />
            </button>
          )}
        </div>

        {/* Nav links */}
        <nav className="flex-1 px-3 py-4 space-y-1">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={onClose}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `flex items-center ${collapsed ? 'lg:justify-center lg:px-0' : ''} gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-500/15 text-brand-400'
                    : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`
              }
            >
              <Icon size={20} className="shrink-0" />
              <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Logout */}
        <div className="px-3 pb-4">
          <button
            onClick={onLogout}
            title={collapsed ? 'Logout' : undefined}
            className={`flex items-center ${collapsed ? 'lg:justify-center lg:px-0' : ''} gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-gray-400 hover:bg-gray-800 hover:text-white transition-colors`}
          >
            <LogOut size={20} className="shrink-0" />
            <span className={collapsed ? 'lg:hidden' : ''}>Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
}
