import React, { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { Organization } from '../types/memory';

interface SettingsPageProps {
  activeOrg: Organization;
  canResetDemo?: boolean;
  onResetDemoState: () => void;
}

export function SettingsPage({
  activeOrg,
  canResetDemo = true,
  onResetDemoState,
}: SettingsPageProps) {
  const [defaultGraphMode, setDefaultGraphMode] = useState<'global' | 'local'>(
    'global'
  );
  const [driftAlertsEnabled, setDriftAlertsEnabled] = useState(true);
  const [showEdgeLabelsOnHover, setShowEdgeLabelsOnHover] = useState(true);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(
      'Preview preferences updated in temporary view state (not persisted across navigation or reload).'
    );
    window.setTimeout(() => setSavedNotice(null), 2800);
  };

  return (
    <div className="p-5 lg:p-8 max-w-[920px] mx-auto space-y-8">
      <div className="pb-5 border-b border-[#273244]">
        <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
          Workspace Settings
        </h2>
        <p className="text-[13.5px] text-[#8995A8] mt-1">
          Configure demonstration environment context, graph exploration defaults, and memory alert preferences.
        </p>
      </div>

      <section className="rounded-xl bg-[#121821] border border-[#273244] p-6 space-y-4">
        <h3 className="text-[15.5px] font-semibold text-[#E7ECF4]">
          Organization Context
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
          <div className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244]">
            <div className="text-[11.5px] text-[#8995A8]">Active Workspace</div>
            <div className="font-medium text-[#E7ECF4] mt-1">
              {activeOrg.name}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244]">
            <div className="text-[11.5px] text-[#8995A8]">Data Mode</div>
            <div className="font-medium text-[#E7ECF4] mt-1">
              {activeOrg.isDemo
                ? 'Local Demonstration Dataset (Synthetic)'
                : 'Connected FastAPI Backend (/api/v1)'}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244]">
            <div className="text-[11.5px] text-[#8995A8]">Operating Region</div>
            <div className="font-medium text-[#E7ECF4] mt-1">
              {activeOrg.region}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-[#171E29] border border-[#273244]">
            <div className="text-[11.5px] text-[#8995A8]">Workspace Context</div>
            <div className="font-mono text-[12px] text-[#89ABFF] mt-1">
              {activeOrg.subtitle}
            </div>
          </div>
        </div>
      </section>

      <form
        onSubmit={handleSave}
        className="rounded-xl bg-[#121821] border border-[#273244] p-6 space-y-6"
      >
        <div>
          <h3 className="text-[15.5px] font-semibold text-[#E7ECF4]">
            Graph & Intelligence Preferences
          </h3>
          <p className="text-[12px] text-[#8995A8] mt-1">
            Temporary view-state controls for demonstration preview; preference changes are not persisted.
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#273244]">
            <div>
              <label
                htmlFor="default-graph-scope"
                className="text-[13.5px] font-medium text-[#E7ECF4]"
              >
                Default Knowledge Graph Scope
              </label>
              <p className="text-[12.5px] text-[#8995A8] mt-0.5">
                Choose whether opening Knowledge Graph starts with the full organizational map or a focused neighborhood.
              </p>
            </div>
            <select
              id="default-graph-scope"
              value={defaultGraphMode}
              onChange={(e) =>
                setDefaultGraphMode(e.target.value as 'global' | 'local')
              }
              className="h-9 px-3 rounded-lg bg-[#0D1117] border border-[#273244] text-[13px] text-[#E7ECF4] shrink-0"
            >
              <option value="global">Global Organizational Graph</option>
              <option value="local">Local Neighborhood Focus</option>
            </select>
          </div>

          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#273244]">
            <div>
              <div className="text-[13.5px] font-medium text-[#E7ECF4]">
                Assumption Drift Notifications
              </div>
              <p className="text-[12.5px] text-[#8995A8] mt-0.5">
                Flag when newly indexed documents contradict operational assumptions attached to active decisions.
              </p>
            </div>
            <input
              type="checkbox"
              aria-label="Enable assumption drift notifications"
              checked={driftAlertsEnabled}
              onChange={(e) => setDriftAlertsEnabled(e.target.checked)}
              className="mt-1 w-4 h-4 accent-[#648DFF] rounded"
            />
          </div>

          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[13.5px] font-medium text-[#E7ECF4]">
                Highlight Neighboring Relationships on Hover
              </div>
              <p className="text-[12.5px] text-[#8995A8] mt-0.5">
                Dim unconnected nodes and display relationship edge labels when inspecting graph neighborhoods.
              </p>
            </div>
            <input
              type="checkbox"
              aria-label="Highlight neighboring relationships on hover"
              checked={showEdgeLabelsOnHover}
              onChange={(e) => setShowEdgeLabelsOnHover(e.target.checked)}
              className="mt-1 w-4 h-4 accent-[#648DFF] rounded"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-[#273244] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12.5px] text-[#4CD6BA] flex items-center gap-1.5 min-h-[20px]">
            {savedNotice && (
              <>
                <Check className="w-4 h-4" />
                <span>{savedNotice}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {canResetDemo && (
              <button
                type="button"
                onClick={() => {
                  onResetDemoState();
                  setSavedNotice('Demonstration data reset to initial state.');
                  window.setTimeout(() => setSavedNotice(null), 2800);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#36455E] text-[13px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#8995A8]" />
                Reset Demo Data
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors whitespace-nowrap"
            >
              Save Preferences
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
