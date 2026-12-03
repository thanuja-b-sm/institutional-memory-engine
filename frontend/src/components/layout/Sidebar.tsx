import React, { useState, useRef, useEffect } from 'react';
import {
  LayoutGrid,
  Network,
  MessageSquareText,
  Clock,
  Sparkles,
  FileText,
  Settings,
  ChevronsUpDown,
  Check,
  LogOut,
  X,
} from 'lucide-react';
import {
  AuthUser,
  MembershipRole,
  NavPage,
  Organization,
} from '../../types/memory';

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  showAsk?: boolean;
  organizations: Organization[];
  activeOrg: Organization;
  onSelectOrg: (org: Organization) => void;
  openInsightCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  currentUser?: AuthUser | null;
  activeUserRole?: MembershipRole;
  showLogout?: boolean;
  onLogout?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'graph', label: 'Knowledge Graph', icon: Network },
  { id: 'ask', label: 'Ask Memory', icon: MessageSquareText },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'insights', label: 'Insights', icon: Sparkles },
  { id: 'sources', label: 'Sources', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function formatInitials(fullName?: string): string {
  if (!fullName) return 'U';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRoleLabel(role?: MembershipRole): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'member':
      return 'Member';
    case 'viewer':
      return 'Viewer';
    default:
      return 'Workspace Member';
  }
}

export function Sidebar({
  activePage,
  onNavigate,
  showAsk = false,
  organizations,
  activeOrg,
  onSelectOrg,
  openInsightCount,
  mobileOpen,
  onCloseMobile,
  currentUser,
  activeUserRole,
  showLogout = false,
  onLogout,
}: SidebarProps) {
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOrgMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleNavClick = (page: NavPage) => {
    onNavigate(page);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#121821] border-r border-[#273244] text-[#E7ECF4]">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-4 h-16 border-b border-[#273244] shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('overview')}
          className="flex items-center gap-2.5 text-left group focus-visible:outline-none"
        >
          <div className="w-8 h-8 rounded-lg bg-[#171E29] border border-[#273244] flex items-center justify-center shrink-0">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="6" cy="7" r="2.5" stroke="#648DFF" strokeWidth="1.75" />
              <circle cx="18" cy="7" r="2.5" stroke="#9A83F5" strokeWidth="1.75" />
              <circle cx="12" cy="17.5" r="2.5" stroke="#2EC4A6" strokeWidth="1.75" />
              <path
                d="M8.3 7.8L15.7 7.8M7.3 9.2L10.8 15.2M16.7 9.2L13.2 15.2"
                stroke="#8995A8"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold tracking-tight text-[#E7ECF4] leading-tight whitespace-nowrap">
              Institutional Memory
            </div>
            <div className="text-[11px] text-[#8995A8] leading-tight whitespace-nowrap mt-0.5">
              Engine
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Organization Switcher */}
      <div className="px-3 py-3 border-b border-[#273244] shrink-0" ref={menuRef}>
        <div className="relative">
          <button
            type="button"
            onClick={() => setOrgMenuOpen((prev) => !prev)}
            aria-expanded={orgMenuOpen}
            aria-label="Switch organization workspace"
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#36455E] transition-colors text-left"
          >
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium text-[#E7ECF4] truncate">
                {activeOrg.name}
              </div>
              <div className="text-[11px] text-[#8995A8] truncate mt-0.5">
                {activeOrg.region || 'PostgreSQL Workspace'}
              </div>
            </div>
            <ChevronsUpDown className="w-3.5 h-3.5 text-[#8995A8] shrink-0" />
          </button>

          {orgMenuOpen && (
            <div
              role="menu"
              className="absolute left-0 right-0 mt-1.5 z-50 rounded-lg bg-[#171E29] border border-[#273244] shadow-xl py-1"
            >
              {organizations.map((org) => {
                const isSelected = org.id === activeOrg.id;
                return (
                  <button
                    key={org.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectOrg(org);
                      setOrgMenuOpen(false);
                    }}
                    className="w-full flex items-start justify-between gap-2 px-3 py-2 text-left hover:bg-[#1E2736] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[#E7ECF4] truncate">
                        {org.name}
                      </div>
                      <div className="text-[11px] text-[#8995A8] truncate">
                        {org.subtitle}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[#648DFF] shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {NAV_ITEMS.filter((item) => item.id !== 'ask' || showAsk).map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                  : 'text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]/60 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#648DFF]' : 'text-[#8995A8]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'insights' && openInsightCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#E5A93C]">
                  {openInsightCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Compact User Profile */}
      <div className="px-3 py-3 border-t border-[#273244] shrink-0">
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              aria-hidden="true"
              className="w-8 h-8 rounded-full bg-[#171E29] border border-[#273244] flex items-center justify-center text-[11.5px] font-semibold text-[#89ABFF] shrink-0"
            >
              {formatInitials(currentUser?.fullName)}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#E7ECF4] truncate">
                {currentUser?.fullName ?? 'Authenticated User'}
              </div>
              <div className="text-[11.5px] text-[#8995A8] truncate">
                {formatRoleLabel(activeUserRole)}
              </div>
            </div>
          </div>
          {showLogout && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="p-1.5 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29] transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[264px] max-w-[82vw] h-full z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
