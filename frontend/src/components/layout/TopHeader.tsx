import React, { useState, useRef, useEffect } from 'react';
import { Bell, Menu, Search, X, ArrowRight } from 'lucide-react';
import {
  AppNotification,
  Entity,
  NavPage,
  Organization,
} from '../../types/memory';
import { searchEntities } from '../../services/memoryService';
import { ENTITY_TYPE_LABELS, getEntityPalette } from '../../utils/semantics';

interface TopHeaderProps {
  activePage: NavPage;
  breadcrumbDetail?: string | null;
  activeOrg: Organization;
  entities: Entity[];
  notifications: AppNotification[];
  onOpenMobileMenu: () => void;
  onSelectEntityFromSearch: (entityId: string) => void;
  onSelectNotification: (notification: AppNotification) => void;
  onMarkAllNotificationsRead: () => void;
}

const PAGE_TITLES: Record<NavPage, string> = {
  overview: 'Overview',
  graph: 'Knowledge Graph',
  ask: 'Ask Memory',
  timeline: 'Timeline',
  insights: 'Insights',
  sources: 'Sources',
  settings: 'Settings',
};

export function TopHeader({
  activePage,
  breadcrumbDetail,
  activeOrg,
  entities,
  notifications,
  onOpenMobileMenu,
  onSelectEntityFromSearch,
  onSelectNotification,
  onMarkAllNotificationsRead,
}: TopHeaderProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const searchResults = query.trim() ? searchEntities(entities, query, 6) : [];

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleChooseEntity = (entityId: string) => {
    onSelectEntityFromSearch(entityId);
    setQuery('');
    setSearchOpen(false);
  };

  return (
    <header className="h-16 bg-[#121821] border-b border-[#273244] px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
      {/* Left: Mobile Trigger + Title & Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline text-[#8995A8] whitespace-nowrap truncate max-w-[190px]">
            {activeOrg.name}
          </span>
          <span className="hidden sm:inline text-[#4B586E]" aria-hidden="true">
            /
          </span>
          <h1 className="text-[15px] font-semibold text-[#E7ECF4] whitespace-nowrap">
            {PAGE_TITLES[activePage]}
          </h1>
          {breadcrumbDetail && (
            <>
              <span className="hidden md:inline text-[#4B586E]" aria-hidden="true">
                /
              </span>
              <span className="hidden md:inline font-mono text-[12.5px] text-[#8995A8] truncate max-w-[200px]">
                {breadcrumbDetail}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Right: Global Search + Notifications + Org Context */}
      <div className="flex items-center gap-3 shrink-0">
        {/* Global Knowledge Search */}
        <div className="relative w-44 sm:w-64 md:w-80" ref={searchRef}>
          <label htmlFor="global-knowledge-search" className="sr-only">
            Search organizational memory
          </label>
          <Search
            className="w-4 h-4 text-[#8995A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="global-knowledge-search"
            type="text"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchOpen(false);
              } else if (e.key === 'Enter' && searchResults.length > 0) {
                handleChooseEntity(searchResults[0].id);
              }
            }}
            placeholder="Search entities, decisions, reports..."
            className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#0D1117] border border-[#273244] text-[13px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF] transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear global search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8995A8] hover:text-[#E7ECF4]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {searchOpen && query.trim().length > 0 && (
            <div className="absolute right-0 left-0 mt-1.5 z-50 rounded-lg bg-[#171E29] border border-[#273244] shadow-2xl overflow-hidden">
              {searchResults.length === 0 ? (
                <div className="px-3.5 py-4 text-[13px] text-[#8995A8]">
                  No memory entities match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                <ul role="listbox" aria-label="Search results" className="divide-y divide-[#273244]/70">
                  {searchResults.map((entity) => {
                    const palette = getEntityPalette(entity.type);
                    return (
                      <li key={entity.id}>
                        <button
                          type="button"
                          onClick={() => handleChooseEntity(entity.id)}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-[#1E2736] transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: palette.hex }}
                                aria-hidden="true"
                              />
                              <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
                                {entity.name}
                              </span>
                              <span className="font-mono text-[11px] text-[#8995A8] shrink-0">
                                {entity.code}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-[#8995A8] mt-0.5 pl-4 truncate">
                              {ENTITY_TYPE_LABELS[entity.type]} · {entity.department}
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-[#6B778B] shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label={`Notifications (${unreadCount} unread)`}
            aria-expanded={notifOpen}
            className="relative w-9 h-9 rounded-lg border border-[#273244] bg-[#171E29] hover:border-[#36455E] flex items-center justify-center text-[#8995A8] hover:text-[#E7ECF4] transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E55B64] text-[10px] font-mono font-medium text-white flex items-center justify-center tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-1.5 w-80 sm:w-96 z-50 rounded-lg bg-[#171E29] border border-[#273244] shadow-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#273244] flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#E7ECF4]">
                  Memory Alerts
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="text-[12px] text-[#648DFF] hover:text-[#89ABFF] transition-colors whitespace-nowrap"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="divide-y divide-[#273244]/70 max-h-80 overflow-y-auto">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      onSelectNotification(n);
                      setNotifOpen(false);
                    }}
                    className={`w-full px-4 py-3 text-left hover:bg-[#1E2736] transition-colors block ${
                      !n.read ? 'bg-[#648DFF]/[0.05]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
                        {n.title}
                      </span>
                      <span className="font-mono text-[11px] text-[#8995A8] shrink-0 tabular-nums">
                        {n.timestamp}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#8995A8] mt-1 leading-relaxed">
                      {n.detail}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Organization Context Label */}
        <div className="hidden xl:flex items-center gap-2 pl-3 border-l border-[#273244] text-[12px] text-[#8995A8] whitespace-nowrap">
          <span>{activeOrg.isDemo ? 'Demonstration Data' : activeOrg.region}</span>
        </div>
      </div>
    </header>
  );
}
