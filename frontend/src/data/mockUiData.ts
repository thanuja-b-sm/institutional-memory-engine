import {
  AppNotification,
  ChatConversation,
  Organization,
} from '../types/memory';

/**
 * Mock-only UI demonstration workspaces, pre-seeded conversations, and alerts
 * that are intentionally separate from the canonical backend business dataset.
 */
export const EMPTY_SANDBOX_ORGANIZATION: Organization = {
  id: 'org-nexora-eu',
  name: 'Nexora Europe Logistics',
  subtitle: 'Demonstration Sandbox · Empty Workspace',
  isDemo: true,
  isEmpty: true,
  region: 'Rotterdam, NL',
};

export const INITIAL_CHAT_CONVERSATIONS: ChatConversation[] = [
  {
    id: 'conv-1042',
    title: 'Why is Order #1042 delayed?',
    updatedAt: 'Nov 12, 2026 · 17:18',
    messages: [
      {
        id: 'msg-u-1',
        role: 'user',
        timestamp: '17:16',
        content: 'Why is Order #1042 delayed?',
      },
      {
        id: 'msg-a-1',
        role: 'assistant',
        timestamp: '17:16',
        summary:
          'Order #1042 (50 units) is at schedule risk because an initial 38-unit warehouse deficit triggered an expedited order with Supplier A under an assumed 48-hour turnaround—an assumption contradicted three days later by Report REP-009 showing Supplier A’s current 10-day average delivery time.',
        content:
          'Memory reconstruction across Sales, Inventory, Procurement, and Logistics traces the delay risk on Delivery DEL-042 through seven linked organizational records:',
        causalChain: [
          {
            label: '1. Order Intake & Stock Deficit',
            detail:
              'Northstar Manufacturing placed Order #1042 for 50 units on Nov 8. Verified cycle count INV-022 confirmed only 12 units available in Warehouse B, leaving a 38-unit deficit.',
            entityIds: ['ORD-1042', 'INV-022'],
          },
          {
            label: '2. Expedited Requisition & Vendor Selection',
            detail:
              'Procurement submitted Purchase Request PR-087 for 38 units. In Meeting MTG-012 (Nov 9), Decision D-014 selected Supplier A over Supplier B based on an assumed 48-hour delivery turnaround (ASM-004).',
            entityIds: ['PR-087', 'D-014', 'MTG-012', 'SUP-A'],
          },
          {
            label: '3. New Evidence & Outbound Hold',
            detail:
              'On Nov 12, Supplier Performance Report REP-009 documented that Supplier A’s actual rolling delivery time increased to 10 days. As a result, outbound Delivery DEL-042 cannot consolidate all 50 units in time for the Nov 16 commitment.',
            entityIds: ['REP-009', 'DEL-042', 'RSK-003'],
          },
        ],
        entityIds: ['ORD-1042', 'INV-022', 'PR-087', 'D-014', 'MTG-012', 'REP-009', 'DEL-042'],
        focusSubgraphIds: ['ORD-1042', 'INV-022', 'PR-087', 'D-014', 'SUP-A', 'ASM-004', 'MTG-012', 'REP-009', 'DEL-042', 'RSK-003'],
        citations: [
          {
            id: 'cit-1',
            sourceId: 'SRC-004',
            documentCode: 'ERP-ORD-1042',
            documentTitle: 'Sales Order Ledger Export — Order #1042',
            fileType: 'DOCX',
            pageNumber: 2,
            department: 'Sales',
            excerpt:
              'Order #1042 confirmed for 50 units HV-400. Customer SLA specifies Nov 16 arrival at Northstar Plant 3.',
          },
          {
            id: 'cit-2',
            sourceId: 'SRC-003',
            documentCode: 'INV-022',
            documentTitle: 'Warehouse B Stock Audit CSV (INV-022)',
            fileType: 'CSV',
            pageNumber: 1,
            department: 'Inventory',
            excerpt:
              'SKU HV-400 physical count: 12 available, 0 in transit; 38-unit deficit against pending Order #1042.',
          },
          {
            id: 'cit-3',
            sourceId: 'SRC-001',
            documentCode: 'MTG-012',
            documentTitle: 'Meeting MTG-012 — Emergency Replenishment Review',
            fileType: 'PDF',
            pageNumber: 3,
            department: 'Management',
            excerpt:
              'Approved Supplier A for PR-087 (38 units) over Supplier B based on assumed 48-hour dispatch turnaround.',
          },
          {
            id: 'cit-4',
            sourceId: 'SRC-002',
            documentCode: 'REP-009',
            documentTitle: 'Supplier Performance Report REP-009',
            fileType: 'PDF',
            pageNumber: 6,
            department: 'Procurement',
            excerpt:
              'Supplier A rolling 30-day average fulfillment increased to 10.0 days; expedited 48-hour lane suspended.',
          },
        ],
        caveat:
          'Demonstration dataset reconstruction based on indexed synthetic records for Nexora Trading & Distribution.',
      },
    ],
  },
  {
    id: 'conv-sup-a',
    title: 'Why was Supplier A selected?',
    updatedAt: 'Nov 11, 2026 · 09:42',
    messages: [
      {
        id: 'msg-u-2',
        role: 'user',
        timestamp: '09:40',
        content: 'Why was Supplier A selected?',
      },
      {
        id: 'msg-a-2',
        role: 'assistant',
        timestamp: '09:40',
        summary:
          'Supplier A was selected under Decision D-014 during Meeting MTG-012 because Procurement and Operations relied on a historical 48-hour expedited delivery turnaround and invoked the <72-hour fast-track waiver (D-011), deferring Supplier B’s 5-day standard SLA.',
        content:
          'Decision rationale reconstructed from Meeting MTG-012 and Policy POL-04:',
        causalChain: [
          {
            label: '1. Urgency Threshold Triggered',
            detail:
              'Purchase Request PR-087 required 38 units rapidly to protect the Nov 16 delivery window on Order #1042.',
            entityIds: ['PR-087', 'ORD-1042'],
          },
          {
            label: '2. Historical Lead-Time Assumption',
            detail:
              'Decision D-014 favored Supplier A over Supplier B based on Q2 dispatch logs showing 48-hour delivery (ASM-004) and 6% lower unit pricing.',
            entityIds: ['D-014', 'SUP-A', 'SUP-B', 'ASM-004'],
          },
          {
            label: '3. Governance Sign-off',
            detail:
              'David Chen and Alex Morgan co-approved D-014 under the fast-track waiver in D-011, while Sarah Wilson released $47,500 via D-015.',
            entityIds: ['PER-DAVID', 'PER-ALEX', 'D-011', 'D-015'],
          },
        ],
        entityIds: ['D-014', 'SUP-A', 'MTG-012', 'ASM-004', 'D-011', 'SUP-B'],
        focusSubgraphIds: ['D-014', 'SUP-A', 'SUP-B', 'ASM-004', 'MTG-012', 'D-011', 'PER-DAVID', 'PER-ALEX'],
        citations: [
          {
            id: 'cit-2-1',
            sourceId: 'SRC-001',
            documentCode: 'MTG-012',
            documentTitle: 'Meeting MTG-012 — Emergency Replenishment Review',
            fileType: 'PDF',
            pageNumber: 3,
            department: 'Management',
            excerpt:
              'Resolution 2.1: Selected Supplier A over Supplier B to meet Nov 11 inbound dock target under assumed 48-hour lane.',
          },
          {
            id: 'cit-2-2',
            sourceId: 'SRC-007',
            documentCode: 'POL-04',
            documentTitle: 'Vendor SLA Verification Guidelines (POL-04)',
            fileType: 'PDF',
            pageNumber: 5,
            department: 'Management',
            excerpt:
              'Clause 4.2: Fast-track single-source approval permitted for urgent orders with documented <72h vendor lead time.',
          },
        ],
        caveat:
          'Demonstration dataset reconstruction. Note that newer Report REP-009 subsequently flagged drift in Supplier A’s delivery lead time.',
      },
    ],
  },
];

export const INITIAL_NOTIFICATIONS: AppNotification[] = [
  {
    id: 'notif-1',
    title: 'Potential Assumption Drift: Supplier A',
    detail: 'Report REP-009 (10 days) contradicts the 48-hour premise in Decision D-014.',
    timestamp: '2h ago',
    read: false,
    targetPage: 'insights',
    targetEntityId: 'D-014',
    semantic: 'risk',
  },
  {
    id: 'notif-2',
    title: 'Delivery DEL-042 Schedule Risk Flagged',
    detail: '38 replenishment units from PR-087 remain unreceived ahead of Nov 15 carrier cutoff.',
    timestamp: '3h ago',
    read: false,
    targetPage: 'graph',
    targetEntityId: 'DEL-042',
    semantic: 'event',
  },
  {
    id: 'notif-3',
    title: 'Source Extraction Failed: Legacy Annex',
    detail: 'Q3_Legacy_SupplierA_Scan_Corrupted.pdf requires an unlocked file copy.',
    timestamp: '2d ago',
    read: true,
    targetPage: 'sources',
    semantic: 'evidence',
  },
];
