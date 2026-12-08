import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useWorkspace } from '../../context/WorkspaceContext';
import { apiGet, apiPost, apiPut, apiDelete } from '../../api/client';
import AccessDenied from '../../components/AccessDenied';
import CSVFieldMappingModal from '../../components/CSVFieldMappingModal';
import PageLayoutModal from '../../components/PageLayoutModal';
import { getVisibleViewFields, getFieldsBySection, fetchPageLayout, normalizeObjectKey } from '../../utils/pageLayoutUtils';
import {
  Edit3,
  Mail,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  Square,
  Calendar,
  User,
  Building2,
  Hash,
  FileText,
  Briefcase,
  Users,
  ExternalLink,
  Plus,
  Package,
  Trash2,
  Search,
  X,
  Tag,
  LayoutTemplate,
  CheckCircle2,
  DollarSign,
  TrendingUp,
  RefreshCw,
  Layers,
  AlertTriangle,
  MapPin,
  Sparkles,
  Download,
  UploadCloud,
  UserMinus,
  FolderPlus,
} from 'lucide-react';

/* ═══════════ DASHBOARD COLOR SYSTEM (UI only) ═══════════ */
const C = {
  bannerGrad: 'linear-gradient(115deg,#0b1220 0%,#0f1c2e 45%,#0a2a2a 100%)',
  canvasGrad: 'linear-gradient(135deg,#eef0ff 0%,#f3f6fb 45%,#e6f7f6 100%)',
  primaryGrad: 'linear-gradient(135deg,#6366f1,#22d3ee)',
  indigo: '#6366f1',
  cyan: '#22d3ee',
  success: '#34d399',
  danger: '#fb7185',
  text: '#1c2033',
  dim: '#6b7290',
  border: '#e6e9f2',
  card: '#ffffff',
};

/* ─── Avatar helper ───────────── */
function getInitials(str) {
  if (!str) return 'U';
  const parts = String(str).trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : String(str).slice(0, 2).toUpperCase();
}

const TONES = [
  'linear-gradient(135deg,#6366f1,#a78bfa)',
  'linear-gradient(135deg,#fb7185,#f472b6)',
  'linear-gradient(135deg,#22d3ee,#38bdf8)',
  'linear-gradient(135deg,#34d399,#5eead4)',
  'linear-gradient(135deg,#fbbf24,#fb923c)',
  'linear-gradient(135deg,#818cf8,#c4b5fd)',
];

function avatarFor(name, size = 48, ring) {
  const text = getInitials(name);
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size >= 48 ? 18 : 10,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: TONES[(text.charCodeAt(0) || 0) % TONES.length],
        color: '#fff',
        fontSize: size * 0.34,
        fontWeight: 700,
        flexShrink: 0,
        letterSpacing: '0.02em',
        boxShadow: ring
          ? '0 0 0 3px rgba(255,255,255,0.12), 0 12px 28px -12px rgba(34,211,238,.6)'
          : '0 6px 16px -8px rgba(16,20,40,.45)',
      }}
    >
      {text}
    </div>
  );
}

function smallAvatar(name, size = 26) {
  return avatarFor(name, size);
}

/* ─── Picklist status badge ─── */
function statusBadge(val) {
  if (!val) return <span style={{ color: C.dim }}>—</span>;
  const str = String(val).toLowerCase();
  let color;

  if (['new', 'qualified', 'won', 'active', 'completed', 'closed won'].some((s) => str.includes(s))) {
    color = C.success;
  } else if (['working', 'contacted', 'in progress', 'proposal', 'negotiation', 'needs analysis'].some((s) => str.includes(s))) {
    color = C.indigo;
  } else if (['nurturing', 'unqualified', 'lost', 'inactive', 'canceled', 'closed lost'].some((s) => str.includes(s))) {
    color = C.danger;
  } else {
    color = C.dim;
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        padding: '4px 11px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 700,
        color,
        background: `${color}1f`,
        border: `1px solid ${color}55`,
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {val}
    </span>
  );
}

/* ─── Product Family Badge Helper ─── */
function familyBadge(family) {
  if (!family) return null;
  const f = String(family).toLowerCase();
  let bg = '#f1f5f9';
  let color = '#475569';
  let border = '#cbd5e1';

  if (f.includes('software')) {
    bg = '#e0e7ff';
    color = '#3730a3';
    border = '#c7d2fe';
  } else if (f.includes('service')) {
    bg = '#d1fae5';
    color = '#065f46';
    border = '#a7f3d0';
  } else if (f.includes('add-on') || f.includes('addon')) {
    bg = '#fef3c7';
    color = '#92400e';
    border = '#fde68a';
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '3px 10px',
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 700,
        background: bg,
        color: color,
        border: `1px solid ${border}`,
      }}
    >
      <Tag size={11} />
      {family}
    </span>
  );
}

/* ─── UUID format validator ─── */
const isUuid = (val) =>
  Boolean(val && typeof val === 'string' && /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.test(val.trim()));

/* ─── Format Lookup & Owner IDs to Human Names ─── */
function formatLookupValue(fieldName, val, record, currentUser, organization, company, lookupMap = {}) {
  const nameLower = String(fieldName || '').toLowerCase();

  if (nameLower.includes('owner') || nameLower.includes('created_by') || nameLower.includes('updated_by') || nameLower.includes('user')) {
    if (val && isUuid(val)) {
      if (lookupMap && lookupMap[val]) {
        const u = lookupMap[val];
        const uName = u.name || u.display_name || (`${u.first_name || ''} ${u.last_name || ''}`.trim()) || u.email;
        if (uName && !isUuid(uName)) return uName;
      }
      if (lookupMap.users?.[val]) {
        const u = lookupMap.users[val];
        const uName = u.name || u.display_name || (`${u.first_name || ''} ${u.last_name || ''}`.trim()) || u.email;
        if (uName && !isUuid(uName)) return uName;
      }
      if (lookupMap.all?.[val]) {
        const u = lookupMap.all[val];
        const uName = u.name || u.display_name || (`${u.first_name || ''} ${u.last_name || ''}`.trim()) || u.email;
        if (uName && !isUuid(uName)) return uName;
      }
      if (currentUser && (val === currentUser.id || val === currentUser.user_id)) {
        const cName = currentUser.name || (`${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim()) || currentUser.email || 'Admin User';
        return cName;
      }
    }
    if (val && typeof val === 'string' && !isUuid(val)) return val;
    if (record?.created_by_name) return record.created_by_name;
    if (record?.created_by_user?.name) return record.created_by_user.name;
    if (record?.owner_name) return record.owner_name;
    if (record?.owner?.name) return record.owner.name;
    return 'Unassigned';
  }

  if (!val) return '—';

  if (nameLower.includes('company') || nameLower.includes('organization') || nameLower.includes('account')) {
    if (isUuid(val)) {
      const compObj = lookupMap.companies?.[val] || lookupMap.all?.[val] || (lookupMap && lookupMap[val]);
      if (compObj) {
        const compName = compObj.name || compObj.company_name || compObj.account_name || compObj.data?.name || compObj.data?.company_name;
        if (compName && !isUuid(compName)) return compName;
      }
      if (record?.company_name) return record.company_name;
      if (record?.company?.name) return record.company.name;
      if (record?.data?.company_name) return record.data.company_name;
      if (record?.company && typeof record.company === 'string' && !isUuid(record.company)) return record.company;
      if (organization?.name) return organization.name;
      if (company?.name) return company.name;
      return '—';
    }
    return String(val);
  }

  if (nameLower.includes('contact')) {
    if (isUuid(val)) {
      const contObj = lookupMap.contacts?.[val] || lookupMap.all?.[val] || (lookupMap && lookupMap[val]);
      if (contObj) {
        const contName = contObj.name || (`${contObj.first_name || ''} ${contObj.last_name || ''}`.trim()) || contObj.email;
        if (contName && !isUuid(contName)) return contName;
      }
      if (record?.contact_name) return record.contact_name;
      if (record?.contact?.name) return record.contact.name;
      if (record?.data?.contact_name) return record.data.contact_name;
      if (record?.contact && typeof record.contact === 'string' && !isUuid(record.contact)) return record.contact;
      return '—';
    }
    return String(val);
  }

  if (isUuid(val)) {
    if (lookupMap.all?.[val]) {
      const item = lookupMap.all[val];
      const itemName = item.name || item.company_name || item.display_name;
      if (itemName && !isUuid(itemName)) return itemName;
    }
    const resolvedName = record?.[`${fieldName}_name`] || record?.[fieldName?.replace('_id', '')]?.name;
    if (resolvedName && !isUuid(resolvedName)) return resolvedName;
    return '—';
  }

  return String(val);
}

/* ─── Clean Date Formatter ─── */
function formatDateValue(val, isDateTime = null) {
  if (!val) return '—';
  const str = String(val).trim();

  // Preserve calendar date for date-only values (YYYY-MM-DD) without local-timezone day shift
  const dateOnlyMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch && isDateTime !== true) {
    const [, y, m, d] = dateOnlyMatch;
    const utcDate = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (!isNaN(utcDate.getTime())) {
      return utcDate.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
    }
  }

  if (str.includes('T') || str.includes('-') || !isNaN(Date.parse(str))) {
    try {
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const hasTime = isDateTime === true || (isDateTime === null && (str.includes('T') || str.includes(':')));
        if (hasTime && isDateTime !== false) {
          const datePart = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
          const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
          return `${datePart}, ${timePart}`;
        }
        return d.toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          timeZone: isDateTime === false ? 'UTC' : undefined,
        });
      }
    } catch (e) { }
  }
  return str;
}
const URL_FIELD_KEYWORDS = ['url', 'website', 'domain', 'linkedin', 'twitter', 'facebook', 'instagram', 'youtube', 'link'];

const isUrlField = (fieldName = '', fieldType = '') => {
  if (String(fieldType || '').toLowerCase() === 'url') return true;
  const lower = String(fieldName || '').toLowerCase();
  return URL_FIELD_KEYWORDS.some((kw) => lower.includes(kw));
};

const isUrlValue = (val) => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.includes('@') || /\s/.test(trimmed)) return false;
  return /^(https?:\/\/|www\.)\S+\.\S+/i.test(trimmed) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(trimmed);
};

const normalizeUrl = (raw) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

function renderUrlLink(val) {
  if (!val || !isUrlValue(String(val))) {
    return <span style={{ color: C.dim }}>{val || '—'}</span>;
  }
  const strVal = String(val).trim();
  return (
    <a
      href={normalizeUrl(strVal)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        color: '#2563eb',
        fontWeight: 600,
        textDecoration: 'underline',
        wordBreak: 'break-all',
      }}
    >
      {strVal}
      <ExternalLink size={12} style={{ flexShrink: 0, opacity: 0.75 }} />
    </a>
  );
}

/* ─── Field Icon Helper ─── */
function fieldIcon(fieldName, fieldType) {
  const n = (fieldName || '').toLowerCase();
  const p = { size: 14, color: '#9aa1bb' };
  if (n.includes('date') || fieldType === 'datetime' || fieldType === 'date') return <Calendar {...p} />;
  if (n.includes('owner') || n.includes('user') || n.includes('created_by') || n.includes('updated_by')) return <User {...p} />;
  if (n.includes('company') || n.includes('account') || n.includes('organization')) return <Building2 {...p} />;
  if (n.includes('contact')) return <User {...p} />;
  if (n.includes('email')) return <Mail {...p} />;
  if (n.includes('address') || fieldType === 'address' || n.includes('street') || n.includes('city') || n.includes('state') || n.includes('country') || n.includes('zip')) return <MapPin {...p} />;
  if (n.includes('note') || n.includes('description')) return <FileText {...p} />;
  if (fieldType === 'number' || fieldType === 'currency' || n.includes('amount')) return <Hash {...p} />;
  return null;
}

/* ─── Merge Record Details & System Information fields (Created & Modified pushed to END) ─── */
function getAllMergedFields(fields, record, objectTypeId) {
  const f = fields ? [...fields] : [];

  const lowerObj = String(objectTypeId || '').toLowerCase();
  if (lowerObj.includes('company') || lowerObj.includes('account')) {
    const stdCompFields = [
      { id: 'f_billing_address', name: 'billing_address', label: 'Billing Address', type: 'address' },
      { id: 'f_shipping_address', name: 'shipping_address', label: 'Shipping Address', type: 'address' },
    ];
    stdCompFields.forEach((scf) => {
      if (!f.some((existing) => (existing.name || '').toLowerCase() === scf.name)) {
        f.push(scf);
      }
    });
  }

  const detailsFields = [];
  const sysFieldsMap = new Map();

  f.forEach((x) => {
    const n = (x.name || '').toLowerCase();
    if (n !== 'id' && n !== 'organization_id' && n !== 'is_deleted') {
      if (n.includes('created') || n.includes('updated') || n.includes('modified')) {
        sysFieldsMap.set(n, x);
      } else {
        detailsFields.push(x);
      }
    }
  });

  if (!sysFieldsMap.has('created_at') && !sysFieldsMap.has('created_date') && (record?.created_at || record?.created_date)) {
    sysFieldsMap.set('created_at', { name: 'created_at', label: 'Created Date', type: 'datetime' });
  }
  if (!sysFieldsMap.has('created_by') && (record?.created_by || record?.owner_name)) {
    sysFieldsMap.set('created_by', { name: 'created_by', label: 'Created By', type: 'user' });
  }
  if (!sysFieldsMap.has('updated_at') && !sysFieldsMap.has('modified_date') && (record?.updated_at || record?.modified_date)) {
    sysFieldsMap.set('updated_at', { name: 'updated_at', label: 'Modified Date', type: 'datetime' });
  }
  if (!sysFieldsMap.has('updated_by') && record?.updated_by) {
    sysFieldsMap.set('updated_by', { name: 'updated_by', label: 'Modified By', type: 'user' });
  }

  const sysFields = Array.from(sysFieldsMap.values());

  // Push created & modified fields to the very end of layout
  return [...detailsFields, ...sysFields];
}

/* ─── Object Badge Icon Helper ─── */
function objectIcon(objectTypeId) {
  const t = String(objectTypeId || '').toLowerCase();
  if (t.includes('deal')) return <DollarSign size={12} style={{ color: '#00d699' }} />;
  if (t.includes('lead') || t.includes('contact')) return <User size={12} style={{ color: '#00d699' }} />;
  if (t.includes('company') || t.includes('account')) return <Building2 size={12} style={{ color: '#00d699' }} />;
  if (t.includes('project')) return <Briefcase size={12} style={{ color: '#00d699' }} />;
  return <Layers size={12} style={{ color: '#00d699' }} />;
}

/* ─── Derive Rich Left-side Header Sub-metadata ─── */
function deriveHeaderMetadata(objectTypeId, record, currentUser, organization, company, lookupMap) {
  if (!record) return [];
  const items = [];

  const email = record.email || (record.data && record.data.email);
  if (email) {
    items.push({ icon: 'email', label: email });
  }

  const ownerVal = formatLookupValue('owner', record.owner_id || record.owner, record, currentUser, organization, company, lookupMap);
  if (ownerVal && ownerVal !== '—') {
    items.push({ icon: 'user', label: `Owner: ${ownerVal}` });
  }

  const createdDate = record.created_at || record.created_date;
  if (createdDate) {
    items.push({ icon: 'calendar', label: `Created: ${formatDateValue(createdDate)}` });
  }

  return items;
}

/* ─── Number & Currency Formatter for KPI tiles ─── */
function formatKPIValue(val, isCurrency = false) {
  if (!val) return '—';
  const num = Number(String(val).replace(/[^0-9.-]+/g, ''));
  if (isNaN(num)) return String(val);
  if (num >= 1_000_000_000) return isCurrency ? `$${(num / 1_000_000_000).toFixed(1)}B` : `${(num / 1_000_000_000).toFixed(1)}B`;
  if (num >= 1_000_000) return isCurrency ? `$${(num / 1_000_000).toFixed(1)}M` : `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return isCurrency ? `$${(num / 1_000).toFixed(0)}K` : `${(num / 1_000).toFixed(0)}K`;
  return isCurrency ? `$${num.toLocaleString()}` : num.toLocaleString();
}

/* ─── Derive 3 dynamic KPI glassmorphism stat tiles for Header Banner (Strict Empirical Data) ─── */
function deriveHeaderTiles(objectTypeId, record, currentUser, organization, company, lookupMap) {
  if (!record) return [];
  const type = String(objectTypeId || '').toLowerCase();

  const getRealVal = (keys) => {
    for (const k of keys) {
      if (record[k] !== undefined && record[k] !== null && record[k] !== '') return String(record[k]);
      if (record.data && record.data[k] !== undefined && record.data[k] !== null && record.data[k] !== '') return String(record.data[k]);
    }
    return null;
  };

  const tiles = [];

  if (type.includes('deal')) {
    const val = getRealVal(['amount', 'value', 'deal_value', 'total']);
    if (val) tiles.push({ label: 'Value', value: formatKPIValue(val, true), color: '#00b09b' });

    const stage = getRealVal(['stage', 'status']);
    if (stage) tiles.push({ label: 'Stage', value: stage, color: '#4facfe' });

    const target = getRealVal(['close_date', 'expected_close_date', 'target_date']);
    if (target) tiles.push({ label: 'Target', value: formatDateValue(target), color: '#a18cd1' });
  } else if (type.includes('lead')) {
    const status = getRealVal(['status', 'lead_status']);
    if (status) tiles.push({ label: 'Status', value: status, color: '#00b09b' });

    const source = getRealVal(['lead_source', 'source']);
    if (source) tiles.push({ label: 'Source', value: source, color: '#4facfe' });

    const priority = getRealVal(['rating', 'priority', 'score']);
    if (priority) tiles.push({ label: 'Priority', value: priority, color: '#f6d365' });
  } else if (type.includes('contact')) {
    const role = getRealVal(['title', 'job_title', 'role']);
    if (role) tiles.push({ label: 'Role', value: role, color: '#a18cd1' });

    const phone = getRealVal(['phone', 'mobile']);
    if (phone) tiles.push({ label: 'Contact', value: phone, color: '#4facfe' });

    const ownerVal = formatLookupValue('owner', record.owner_id || record.owner, record, currentUser, organization, company, lookupMap);
    if (ownerVal && ownerVal !== '—') tiles.push({ label: 'Owner', value: ownerVal, color: '#00b09b' });
  } else if (type.includes('company') || type.includes('account')) {
    const industry = getRealVal(['industry', 'sector']);
    if (industry) tiles.push({ label: 'Industry', value: industry, color: '#4facfe' });

    const size = getRealVal(['employees', 'size', 'number_of_employees']);
    if (size) tiles.push({ label: 'Size', value: size, color: '#00b09b' });

    const rev = getRealVal(['annual_revenue', 'revenue']);
    if (rev) tiles.push({ label: 'Revenue', value: formatKPIValue(rev, true), color: '#f6d365' });
  } else if (type.includes('segment')) {
    const targetMod = getRealVal(['target_object_type', 'target_module']) || 'contact';
    tiles.push({ label: 'Target', value: targetMod.toUpperCase(), color: '#8b5cf6' });
    const segType = getRealVal(['type', 'segment_type']) || 'STATIC';
    tiles.push({ label: 'Type', value: String(segType).toUpperCase(), color: '#00b09b' });
  }

  // Fallback to real fields if tiles list has < 3 items
  if (tiles.length < 3) {
    const status = getRealVal(['status', 'state', 'stage']);
    if (status && !tiles.some((t) => t.label === 'Status' || t.label === 'Stage')) {
      tiles.push({ label: 'Status', value: status, color: '#00b09b' });
    }

    const created = record.created_at || record.created_date;
    if (created && !tiles.some((t) => t.label === 'Created' || t.label === 'Target')) {
      tiles.push({ label: 'Created', value: formatDateValue(created), color: '#4facfe' });
    }

    const ownerVal = formatLookupValue('owner', record.owner_id || record.owner, record, currentUser, organization, company, lookupMap);
    if (ownerVal && ownerVal !== '—' && !tiles.some((t) => t.label === 'Owner')) {
      tiles.push({ label: 'Owner', value: ownerVal, color: '#a18cd1' });
    }
  }

  return tiles.slice(0, 3);
}

/* ═══════════════════════════════════════════════════════════════
   StageProgress  (Interactive Deal & Lead Stage Pipeline)
   ═══════════════════════════════════════════════════════════════ */
function StageProgress({ record, meta, objectTypeId, recordId, onRecordUpdated, onEdit, emailVal }) {
  const stageField =
    meta?.fields?.find((f) => (f.name || f.api_name || '').toLowerCase() === 'stage') ||
    meta?.fields?.find((f) => (f.name || f.api_name || '').toLowerCase() === 'status');

  let defaultStages = [];

  if (stageField) {
    if (Array.isArray(stageField.picklist_values) && stageField.picklist_values.length > 0) {
      defaultStages = stageField.picklist_values.map(String);
    } else if (Array.isArray(stageField.picklistValues) && stageField.picklistValues.length > 0) {
      defaultStages = stageField.picklistValues.map(String);
    } else if (Array.isArray(stageField.options) && stageField.options.length > 0) {
      defaultStages = stageField.options.map((o) => (typeof o === 'object' ? o.value || o.label : String(o)));
    }
  }

  const currentVal =
    record?.stage ||
    (record?.data && record.data.stage) ||
    record?.status ||
    (record?.data && record.data.status) ||
    (defaultStages.length > 0 ? defaultStages[0] : '');

  const currentIdx = defaultStages.findIndex(
    (s) => String(s).trim().toLowerCase() === String(currentVal).trim().toLowerCase()
  );
  const activeIndex = currentIdx >= 0 ? currentIdx : 0;

  const [selectedIdx, setSelectedIdx] = useState(activeIndex);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [errorModal, setErrorModal] = useState(null);

  const showErrorModal = (message, title = 'Record Rule Error') => {
    setErrorModal({ show: true, title, message });
  };

  useEffect(() => {
    setSelectedIdx(activeIndex);
  }, [activeIndex]);

  if (!defaultStages || defaultStages.length === 0) {
    return null;
  }

  const handleSaveStage = async (targetStage) => {
    setSaving(true);
    // Synchronize both `stage` and `status` fields in payload so backend and state are 100% in sync
    const payload = {
      stage: targetStage,
      status: targetStage,
    };
    if (stageField?.name && stageField.name !== 'stage' && stageField.name !== 'status') {
      payload[stageField.name] = targetStage;
    }

    try {
      let res;
      try {
        res = await apiPut(`/objects/${objectTypeId}/${recordId}`, payload);
      } catch (err) {
        res = await apiPut(`/${objectTypeId}/${recordId}`, payload);
      }

      const resObj = res?.data || res || {};
      const updatedRecord = {
        ...record,
        ...resObj,
        stage: targetStage,
        status: targetStage,
        data: {
          ...(record?.data || {}),
          ...(resObj.data || {}),
          stage: targetStage,
          status: targetStage,
        },
      };

      const newIdx = defaultStages.findIndex(
        (s) => String(s).trim().toLowerCase() === String(targetStage).trim().toLowerCase()
      );
      if (newIdx >= 0) {
        setSelectedIdx(newIdx);
      }

      if (onRecordUpdated) onRecordUpdated(updatedRecord);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2500);
    } catch (err) {
      console.error('Failed to update stage:', err);
      const msg = err.response?.data?.message || err.message || 'Unknown error';
      showErrorModal(msg, 'Unable to Update Stage');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = () => {
    if (selectedIdx === activeIndex) {
      if (activeIndex < defaultStages.length - 1) {
        handleSaveStage(defaultStages[activeIndex + 1]);
      }
    } else {
      handleSaveStage(defaultStages[selectedIdx]);
    }
  };

  const isSelectedCurrent = selectedIdx === activeIndex;
  const isLastStage = activeIndex === defaultStages.length - 1;
  const targetStageName = defaultStages[selectedIdx];
  const progressPct = Math.round(((activeIndex + 1) / defaultStages.length) * 100);

  return (
    <div
      style={{
        background: '#ffffff',
        borderRadius: 22,
        padding: '22px 26px',
        border: '1.5px solid #e2e8f0',
        boxShadow: '0 4px 20px rgba(0,0,0,0.04), 0 1px 3px rgba(0,0,0,0.03)',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        margin: '8px 0',
        boxSizing: 'border-box',
        position: 'relative',
      }}
    >
      {/* Top Header Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 38, height: 38, borderRadius: 12,
              background: 'linear-gradient(135deg, #6366f1, #3b82f6)',
              color: '#ffffff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(99,102,241,0.3)',
            }}
          >
            <TrendingUp size={19} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em' }}>
              Stage Progress
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b', fontWeight: 500 }}>
              Current Stage: <strong style={{ color: '#0f172a' }}>{currentVal}</strong>
            </p>
          </div>
        </div>

        {/* Dynamic Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {justSaved && (
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#16a34a', display: 'flex', alignItems: 'center', gap: 5 }}>
              <CheckCircle2 size={16} /> Updated!
            </span>
          )}

          <button
            onClick={handleAction}
            disabled={saving || (isSelectedCurrent && isLastStage)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '10px 22px', borderRadius: 12,
              fontSize: 13.5, fontWeight: 700, color: '#ffffff',
              background: saving || (isSelectedCurrent && isLastStage)
                ? '#94a3b8'
                : 'linear-gradient(135deg, #6366f1, #3b82f6)',
              border: 'none', cursor: saving || (isSelectedCurrent && isLastStage) ? 'not-allowed' : 'pointer',
              boxShadow: saving || (isSelectedCurrent && isLastStage) ? 'none' : '0 6px 18px rgba(99,102,241,0.35)',
              transition: 'all 0.2s ease',
            }}
          >
            {saving ? (
              <>
                <RefreshCw size={15} style={{ animation: 'dp-spin 0.8s linear infinite' }} /> Updating...
              </>
            ) : isSelectedCurrent ? (
              isLastStage ? (
                <>
                  <CheckCircle2 size={16} /> Stage Completed
                </>
              ) : (
                <>
                  <CheckCircle2 size={16} /> Mark Stage as Complete
                </>
              )
            ) : (
              <>
                <CheckCircle2 size={16} /> Mark as {targetStageName}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Stage Flow Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          overflowX: 'auto',
          padding: '4px 2px',
          scrollbarWidth: 'thin',
        }}
      >
        {defaultStages.map((stgName, idx) => {
          const isPassed = idx < activeIndex;
          const isActive = idx === activeIndex;
          const isSelected = idx === selectedIdx;
          const isHovered = idx === hoveredIdx;
          const isWon = String(stgName).toLowerCase().includes('won');
          const isLost = String(stgName).toLowerCase().includes('lost');

          let bg = '#f8fafc';
          let border = '1.5px solid #e2e8f0';
          let color = '#64748b';
          let badgeBg = '#e2e8f0';
          let badgeColor = '#475569';
          let icon = null;

          if (isPassed) {
            bg = '#f0fdf4';
            border = '1.5px solid #a7f3d0';
            color = '#15803d';
            badgeBg = '#dcfce7';
            badgeColor = '#166534';
            icon = '✓';
          } else if (isActive) {
            if (isWon) {
              bg = 'linear-gradient(135deg, #10b981, #047857)';
              border = 'none';
              color = '#ffffff';
              badgeBg = 'rgba(255,255,255,0.25)';
              badgeColor = '#fff';
              icon = '🏆';
            } else if (isLost) {
              bg = 'linear-gradient(135deg, #f43f5e, #be123c)';
              border = 'none';
              color = '#ffffff';
              badgeBg = 'rgba(255,255,255,0.25)';
              badgeColor = '#fff';
              icon = '✕';
            } else {
              bg = 'linear-gradient(135deg, #6366f1, #3b82f6)';
              border = 'none';
              color = '#ffffff';
              badgeBg = 'rgba(255,255,255,0.22)';
              badgeColor = '#fff';
              icon = '★';
            }
          }

          return (
            <div
              key={stgName}
              onClick={() => setSelectedIdx(idx)}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{
                flex: 1,
                minWidth: 128,
                display: 'flex',
                alignItems: 'center',
                justifyContent: icon ? 'flex-start' : 'center',
                gap: 8,
                padding: '11px 14px',
                borderRadius: 14,
                background: isHovered && !isActive ? '#f1f5f9' : bg,
                border: isSelected && !isActive ? '2.5px solid #6366f1' : border,
                boxShadow: isActive
                  ? '0 8px 22px rgba(99,102,241,0.35)'
                  : isSelected
                    ? '0 4px 14px rgba(99,102,241,0.2)'
                    : isHovered
                      ? '0 4px 12px rgba(0,0,0,0.06)'
                      : 'none',
                color,
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                userSelect: 'none',
                transform: isHovered || isSelected ? 'translateY(-2px)' : 'none',
              }}
            >
              {icon && (
                <div
                  style={{
                    width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: badgeBg, color: badgeColor,
                    fontSize: 11, fontWeight: 800,
                  }}
                >
                  {icon}
                </div>
              )}
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: isActive ? 800 : isSelected ? 700 : 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {stgName}
              </span>
            </div>
          );
        })}
      </div>

      {errorModal && ReactDOM.createPortal(
        <div
          className="fade-in"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            zIndex: 999999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            className="fade-in-up"
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '24px',
              padding: '32px 28px 24px',
              maxWidth: '440px',
              width: '100%',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(0,0,0,0.05)',
              textAlign: 'center',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setErrorModal(null)}
              style={{
                position: 'absolute',
                top: 16,
                right: 16,
                background: 'none',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                padding: 6,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f1f5f9'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              <X size={18} />
            </button>

            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                backgroundColor: '#fef2f2',
                color: '#ef4444',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
                boxShadow: '0 0 0 8px #fff5f5',
              }}
            >
              <AlertTriangle size={28} />
            </div>

            <h3
              className="font-display"
              style={{
                margin: '0 0 8px 0',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '-0.02em',
              }}
            >
              {errorModal.title || 'Record Rule Error'}
            </h3>

            <p
              style={{
                margin: '0 0 24px 0',
                fontSize: '0.92rem',
                color: '#475569',
                lineHeight: 1.55,
                fontWeight: 500,
              }}
            >
              {errorModal.message}
            </p>

            <button
              type="button"
              onClick={() => setErrorModal(null)}
              style={{
                width: '100%',
                padding: '12px 20px',
                fontSize: '0.9rem',
                fontWeight: 700,
                color: '#ffffff',
                backgroundColor: '#ef4444',
                border: 'none',
                borderRadius: '12px',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(239, 68, 68, 0.35)',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#dc2626'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ef4444'}
            >
              OK
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   DetailPage
   ═══════════════════════════════════════════════════════════════ */
function DetailPage({ recordId: propRecordId, objectTypeId: propObjectTypeId, onClose, onEdit }) {
  const params = useParams();
  const objectTypeId = propObjectTypeId || params.objectTypeId;
  const recordId = propRecordId || params.recordId;

  const { objectTypes, permissions, currentUser, organization, company } = useWorkspace();
  const navigate = useNavigate();

  const rawMeta = objectTypes ? objectTypes[objectTypeId] : null;
  const metaApiName = String(rawMeta?.api_name || rawMeta?.name || objectTypeId || '').toLowerCase();
  const cleanObjKey = metaApiName;
  const keySingular = cleanObjKey.endsWith('ies') ? `${cleanObjKey.slice(0, -3)}y` : (cleanObjKey.endsWith('s') ? cleanObjKey.slice(0, -1) : cleanObjKey);
  const keyPlural = cleanObjKey.endsWith('y') ? `${cleanObjKey.slice(0, -1)}ies` : (cleanObjKey.endsWith('s') ? cleanObjKey : `${cleanObjKey}s`);
  const rawIdKey = String(objectTypeId || '').toLowerCase();

  const objPerm = permissions ? (
    permissions[cleanObjKey] ||
    permissions[keySingular] ||
    permissions[keyPlural] ||
    permissions[rawIdKey] ||
    (rawMeta?.id && permissions[rawMeta.id])
  ) : null;

  const [record, setRecord] = useState(null);
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('Overview');
  const [converting, setConverting] = useState(false);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [convertError, setConvertError] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (text, type = 'error') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  /* Lookup Data Stores for Related Records & Lookup Resolution */
  const [lookupMap, setLookupMap] = useState({ users: {}, companies: {}, contacts: {}, deals: {}, all: {} });
  const [relatedDeals, setRelatedDeals] = useState([]);
  const [relatedContacts, setRelatedContacts] = useState([]);
  const [relatedForms, setRelatedForms] = useState([]);
  const [allForms, setAllForms] = useState([]);
  const [showLinkFormModal, setShowLinkFormModal] = useState(false);
  const [selectedFormToLink, setSelectedFormToLink] = useState('');
  const [linkingForm, setLinkingForm] = useState(false);
  const [parentCompany, setParentCompany] = useState(null);
  const [primaryContact, setPrimaryContact] = useState(null);
  const [relatedCompanies, setRelatedCompanies] = useState([]);

  /* Segment & Contact Relationship states */
  const [segmentContacts, setSegmentContacts] = useState([]);
  const [selectedSegmentContactIds, setSelectedSegmentContactIds] = useState([]);
  const [contactsToRemoveFromSegment, setContactsToRemoveFromSegment] = useState(null);
  const [associatedSegments, setAssociatedSegments] = useState([]);
  const [allOrgContacts, setAllOrgContacts] = useState([]);
  const [showAddSegmentContactModal, setShowAddSegmentContactModal] = useState(false);
  const [showSegmentImportModal, setShowSegmentImportModal] = useState(false);
  const [addingContacts, setAddingContacts] = useState(false);
  const [contactToRemoveFromSegment, setContactToRemoveFromSegment] = useState(null);
  const [removingSegmentContact, setRemovingSegmentContact] = useState(false);
  const [segmentContactsPage, setSegmentContactsPage] = useState(1);
  const [segmentContactsSearch, setSegmentContactsSearch] = useState('');
  const SEGMENT_CONTACTS_PER_PAGE = 50;

  const filteredSegmentContacts = useMemo(() => {
    if (!segmentContactsSearch.trim()) return segmentContacts;
    const q = segmentContactsSearch.toLowerCase().trim();
    return segmentContacts.filter((ct) => {
      const name = (ct.name || `${ct.first_name || ''} ${ct.last_name || ''}`).toLowerCase();
      const email = (ct.email || ct.data?.email || '').toLowerCase();
      const phone = (ct.phone || ct.data?.phone || ct.mobile || '').toLowerCase();
      const comp = (ct.company_name || ct.data?.company_name || '').toLowerCase();
      return name.includes(q) || email.includes(q) || phone.includes(q) || comp.includes(q);
    });
  }, [segmentContacts, segmentContactsSearch]);

  const totalSegmentContactPages = Math.max(1, Math.ceil(filteredSegmentContacts.length / SEGMENT_CONTACTS_PER_PAGE));
  const paginatedSegmentContacts = useMemo(() => {
    const start = (segmentContactsPage - 1) * SEGMENT_CONTACTS_PER_PAGE;
    return filteredSegmentContacts.slice(start, start + SEGMENT_CONTACTS_PER_PAGE);
  }, [filteredSegmentContacts, segmentContactsPage]);

  /* Products & Line Items state */
  const [lineItems, setLineItems] = useState([]);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState('All');
  const [selectedProdIds, setSelectedProdIds] = useState([]);
  const [editLineItems, setEditLineItems] = useState([]);
  const [showPageLayoutModal, setShowPageLayoutModal] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);

  /* Sync Page Layout from Backend Database (public.page_layouts) */
  useEffect(() => {
    let isMounted = true;
    if (objectTypeId) {
      fetchPageLayout(objectTypeId).then((remoteLayout) => {
        if (isMounted && remoteLayout) {
          setLayoutTick((prev) => prev + 1);
        }
      });
    }

    const handleLayoutChanged = (e) => {
      const targetObj = normalizeObjectKey(objectTypeId);
      if (e.detail?.objectTypeId === targetObj) {
        if (isMounted) setLayoutTick((prev) => prev + 1);
      }
    };

    window.addEventListener('crm-page-layout-changed', handleLayoutChanged);
    return () => {
      isMounted = false;
      window.removeEventListener('crm-page-layout-changed', handleLayoutChanged);
    };
  }, [objectTypeId]);

  useEffect(() => {
    let isMounted = true;
    if (!objectTypeId || !recordId) return;

    setLoading(true);
    setError(null);

    Promise.all([
      apiGet(`/objects/${objectTypeId}/${recordId}`).catch(() => apiGet(`/${objectTypeId}/${recordId}`)),
      apiGet(`/metadata/objects/${objectTypeId}/fields`).catch(() => apiGet(`/objects/${objectTypeId}/fields`)).catch(() => []),
      apiGet('/objects/companies').catch(() => apiGet('/companies')).catch(() => []),
      apiGet('/objects/contacts').catch(() => apiGet('/contacts')).catch(() => []),
      apiGet('/objects/deals').catch(() => apiGet('/deals')).catch(() => []),
      apiGet('/users').catch(() => []),
      String(objectTypeId).toLowerCase().includes('deal') ? apiGet('/objects/product').catch(() => apiGet('/objects/products')).catch(() => []) : Promise.resolve([]),
      String(objectTypeId).toLowerCase().includes('deal') ? apiGet('/objects/deal_line_item').catch(() => apiGet('/objects/deal_line_items')).catch(() => []) : Promise.resolve([]),
      String(objectTypeId).toLowerCase().includes('campaign') ? apiGet('/objects/form_inquiry').catch(() => apiGet('/objects/form_inquiries')).catch(() => []) : Promise.resolve([]),
      String(objectTypeId).toLowerCase().includes('form') ? apiGet('/objects/lead').catch(() => apiGet('/objects/leads')).catch(() => []) : Promise.resolve([])
    ])
      .then(([rec, fList, compListRes, contactListRes, dealListRes, userListRes, prodRes, lineItemRes, formRes, leadRes]) => {
        if (!isMounted) return;
        const recData = (rec?.data && typeof rec.data === 'object' && rec.data.id) ? rec.data : rec;
        setRecord(recData);

        const fieldsData = Array.isArray(fList) ? fList : fList?.data || [];
        if (fieldsData && fieldsData.length > 0) setFields(fieldsData);

        const compList = Array.isArray(compListRes) ? compListRes : compListRes?.data || [];
        const contactList = Array.isArray(contactListRes) ? contactListRes : contactListRes?.data || [];
        setAllOrgContacts(contactList);
        const dealList = Array.isArray(dealListRes) ? dealListRes : dealListRes?.data || [];
        const userList = Array.isArray(userListRes) ? userListRes : userListRes?.data || [];

        // Build lookup maps
        const compMap = {};
        compList.forEach((c) => { compMap[c.id] = c; });

        const contMap = {};
        contactList.forEach((ct) => { contMap[ct.id] = ct; });

        const dlMap = {};
        dealList.forEach((d) => { dlMap[d.id] = d; });

        const uMap = {};
        userList.forEach((u) => { uMap[u.id] = u; });

        setLookupMap({
          companies: compMap,
          contacts: contMap,
          deals: dlMap,
          users: uMap,
          all: { ...compMap, ...contMap, ...dlMap, ...uMap },
        });

        const currentObjKey = String(objectTypeId).toLowerCase();
        const curId = recData?.id || recordId;
        const compId = recData?.company_id || recData?.company || recData?.parent_id || recData?.Company || recData?.Company_id;
        const contactId = recData?.contact_id || recData?.contact || recData?.secondary_parent_id || recData?.Contact || recData?.Contact_id;

        // Universal Relationship Extraction: extracts scalar IDs, multi-record arrays & delimited strings
        const extractRelUuids = (record, keys) => {
          const ids = [];
          const collect = (val) => {
            if (!val) return;
            if (Array.isArray(val)) {
              val.forEach(collect);
            } else if (typeof val === 'string') {
              if (val.includes(';') || val.includes(',')) {
                val.split(/[;,]/).forEach(collect);
              } else if (isUuid(val.trim())) {
                ids.push(val.trim());
              }
            }
          };
          keys.forEach((k) => {
            collect(record?.[k]);
            collect(record?.data?.[k]);
          });
          return [...new Set(ids)];
        };

        const uniqueContactIds = extractRelUuids(recData, [
          'secondary_parent_id', 'contact_id', 'Contact_id', 'contact', 'Contact',
          'contact_ids', 'associated_contact_ids', 'contacts'
        ]);

        const uniqueCompanyIds = extractRelUuids(recData, [
          'parent_id', 'company_id', 'Company_id', 'company', 'Company',
          'company_ids', 'associated_company_ids', 'companies'
        ]);

        // Resolve Primary Contact & Parent Company
        const primaryContObj = (contactId && contMap[contactId])
          ? contMap[contactId]
          : (uniqueContactIds.length > 0 && contMap[uniqueContactIds[0]] ? contMap[uniqueContactIds[0]] : null);
        if (primaryContObj) setPrimaryContact(primaryContObj);

        const parentCompObj = (compId && compMap[compId])
          ? compMap[compId]
          : (uniqueCompanyIds.length > 0 && compMap[uniqueCompanyIds[0]] ? compMap[uniqueCompanyIds[0]] : null);
        if (parentCompObj) setParentCompany(parentCompObj);

        // Pre-populate direct in-memory relationships for Deals and custom objects
        const resolvedDirectContacts = uniqueContactIds.map((id) => contMap[id]).filter(Boolean);
        const resolvedDirectCompanies = uniqueCompanyIds.map((id) => compMap[id]).filter(Boolean);

        if (currentObjKey.includes('deal') || (!currentObjKey.includes('company') && !currentObjKey.includes('contact') && !currentObjKey.includes('segment'))) {
          if (resolvedDirectContacts.length > 0) setRelatedContacts(resolvedDirectContacts);
          if (resolvedDirectCompanies.length > 0) setRelatedCompanies(resolvedDirectCompanies);
        }

        const prodList = Array.isArray(prodRes) ? prodRes : prodRes?.data || [];
        setCatalogProducts(prodList);
        const allLineItems = Array.isArray(lineItemRes) ? lineItemRes : lineItemRes?.data || [];

        if (currentObjKey.includes('company') || currentObjKey.includes('account')) {
          // Server-side, tenant-scoped reverse navigation query for related Contacts and Deals
          apiGet(`/objects/contacts?related_to=${curId}&related_type=company`)
            .then((res) => {
              const list = Array.isArray(res) ? res : (res?.data || []);
              if (isMounted) setRelatedContacts(list);
            })
            .catch((err) => {
              console.error('Failed to fetch related contacts:', err);
              if (isMounted) setRelatedContacts([]);
            });

          apiGet(`/objects/deals?related_to=${curId}&related_type=company`)
            .then((res) => {
              const list = Array.isArray(res) ? res : (res?.data || []);
              if (isMounted) setRelatedDeals(list);
            })
            .catch((err) => {
              console.error('Failed to fetch related deals:', err);
              if (isMounted) setRelatedDeals([]);
            });
        } else if (currentObjKey.includes('contact')) {
          // Server-side, tenant-scoped query for all linked companies and deals
          apiGet(`/objects/companies?related_to=${curId}&related_type=contact`)
            .then((res) => {
              const list = Array.isArray(res) ? res : (res?.data || []);
              if (isMounted) {
                setRelatedCompanies(list);
                if (!parentCompany && list.length > 0) {
                  const prim = list.find((c) => String(c.id) === String(compId || recData?.parent_id)) || list[0];
                  setParentCompany(prim);
                }
              }
            })
            .catch((err) => {
              console.error('Failed to fetch related companies:', err);
              if (isMounted) setRelatedCompanies([]);
            });

          apiGet(`/objects/deals?related_to=${curId}&related_type=contact`)
            .then((res) => {
              const list = Array.isArray(res) ? res : (res?.data || []);
              if (isMounted) setRelatedDeals(list);
            })
            .catch((err) => {
              console.error('Failed to fetch related deals:', err);
              if (isMounted) setRelatedDeals([]);
            });

          apiGet(`/api/segments/by-contact/${curId}`)
            .then((res) => {
              const segs = Array.isArray(res) ? res : res?.data || [];
              setAssociatedSegments(segs);
            })
            .catch(() => setAssociatedSegments([]));
        } else if (currentObjKey.includes('segment')) {
          setSelectedSegmentContactIds([]);
          apiGet(`/api/segments/${curId}/contacts`)
            .then((res) => {
              const cts = res?.data?.contacts || res?.contacts || [];
              setSegmentContacts(cts);
            })
            .catch(() => setSegmentContacts([]));
        } else if (currentObjKey.includes('campaign')) {
          const formList = Array.isArray(formRes) ? formRes : formRes?.data || [];
          setAllForms(formList);
          const matchedForms = formList.filter(
            (f) => String(f.campaign_id) === String(curId) || String(f.data?.campaign_id) === String(curId)
          );
          setRelatedForms(matchedForms);
        } else if (currentObjKey.includes('form')) {
          const leadList = Array.isArray(leadRes) ? leadRes : leadRes?.data || [];
          const matchedLeads = leadList.filter(
            (l) => String(l.form_id) === String(curId) || String(l.data?.form_id) === String(curId)
          );
          // Find deals from these converted leads
          const dealIds = matchedLeads
            .filter((l) => l.status?.toLowerCase() === 'converted' || l.data?.status?.toLowerCase() === 'converted' || l.converted_deal_id || l.data?.converted_deal_id || l.deal_id || l.data?.deal_id)
            .map((l) => String(l.converted_deal_id || l.data?.converted_deal_id || l.deal_id || l.data?.deal_id))
            .filter(Boolean);

          const matchedDeals = dealList.filter((d) => dealIds.includes(String(d.id)));
          setRelatedDeals(matchedDeals);
        } else if (currentObjKey.includes('deal')) {
          if (compId && compMap[compId]) setParentCompany(compMap[compId]);
          if (contactId && contMap[contactId]) setPrimaryContact(contMap[contactId]);

          // Load Line Items for Deal (DB state as primary source of truth)
          let loadedItems = allLineItems.filter(
            (li) => String(li.deal_id) === String(curId) || String(li.data?.deal_id) === String(curId)
          ).map((li) => {
            const data = li.data || {};
            const productId = li.product_id || data.product_id;
            const p = prodList.find((p) => String(p.id) === String(productId));
            return {
              id: li.id,
              productId: productId,
              name: p?.name || data.product_name || 'Unknown Product',
              code: p?.code || data.product_code || p?.data?.code || '',
              quantity: li.quantity || data.quantity || 1,
              salesPrice: li.unit_price || data.unit_price || 0,
              discount: li.discount || data.discount || 0,
              total: li.total_price || data.total_price || 0,
              description: li.description || data.description || ''
            };
          });

          setLineItems(loadedItems);

          if (currentObjKey.includes('deal') && loadedItems && loadedItems.length > 0) {
            const calcTotal = loadedItems.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
            setRecord((prev) => (prev ? { ...prev, amount: calcTotal } : prev));
          }
        }
      })
      .catch((err) => {
        console.error(`Error loading record ${recordId}:`, err);
        if (isMounted) setError(err.message || 'Failed to fetch record from backend server.');
      })
      .finally(() => { if (isMounted) setLoading(false); });

    return () => { isMounted = false; };
  }, [objectTypeId, recordId]);

  /* Synchronize line items & update Deal Amount conditionally */
  const syncLineItemsAndAmount = async (newItems) => {
    setLineItems(newItems);

    const grandTotal = newItems.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
    setRecord((prev) => (prev ? { ...prev, amount: grandTotal } : prev));

    const currentObjKey = String(objectTypeId).toLowerCase();
    if (currentObjKey.includes('deal') && recordId) {
      try {
        const lineItemObjId = 'deal_line_item';

        const currentItemsMap = {};
        lineItems.forEach(item => {
          if (item.id) currentItemsMap[item.id] = item;
        });

        const newItemsMap = {};
        const ops = [];

        for (const item of newItems) {
          if (item.id) {
            newItemsMap[item.id] = item;
            ops.push(apiPut(`/objects/${lineItemObjId}/${item.id}`, {
              name: item.name || 'Line Item',
              deal_id: recordId,
              product_id: item.productId,
              quantity: item.quantity,
              unit_price: item.salesPrice,
              discount: item.discount,
              total_price: item.total,
              description: item.description,
            }));
          } else {
            ops.push(apiPost(`/objects/${lineItemObjId}`, {
              name: item.name || 'Line Item',
              deal_id: recordId,
              product_id: item.productId,
              quantity: item.quantity,
              unit_price: item.salesPrice,
              discount: item.discount,
              total_price: item.total,
              description: item.description,
            }));
          }
        }

        for (const oldItem of lineItems) {
          if (oldItem.id && !newItemsMap[oldItem.id]) {
            ops.push(apiDelete(`/objects/${lineItemObjId}/${oldItem.id}`));
          }
        }

        await Promise.all(ops);

        // Re-fetch to ensure we have the correct DB IDs assigned
        const freshRes = await apiGet(`/objects/${lineItemObjId}`);
        const allLineItems = Array.isArray(freshRes?.data || freshRes) ? (freshRes?.data || freshRes) : [];
        const loadedItems = allLineItems.filter(
          (li) => String(li.deal_id) === String(recordId) || String(li.data?.deal_id) === String(recordId)
        ).map((li) => {
          const data = li.data || {};
          const pid = li.product_id || data.product_id;
          const p = catalogProducts.find((p) => String(p.id) === String(pid));
          return {
            id: li.id,
            productId: pid,
            name: p?.name || data.product_name || 'Unknown Product',
            code: p?.code || data.product_code || p?.data?.code || '',
            quantity: li.quantity || data.quantity || 1,
            salesPrice: li.unit_price || data.unit_price || 0,
            discount: li.discount || data.discount || 0,
            total: li.total_price || data.total_price || 0,
            description: li.description || data.description || ''
          };
        });

        setLineItems(loadedItems);
        const calcTotal = loadedItems.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
        setRecord((prev) => (prev ? { ...prev, amount: calcTotal } : prev));

        const payloadToSync = {
          ...(record || {}),
          amount: grandTotal,
        };
        apiPut(`/objects/${objectTypeId}/${recordId}`, payloadToSync).catch(console.warn);

        const res = await apiGet(`/objects/${lineItemObjId}`);
        const allLI = Array.isArray(res) ? res : res?.data || [];
        const freshItems = allLI.filter(li => String(li.deal_id) === String(recordId) || String(li.data?.deal_id) === String(recordId)).map((li) => {
          const data = li.data || {};
          const productId = li.product_id || data.product_id;
          const p = catalogProducts.find((p) => String(p.id) === String(productId));
          return {
            id: li.id,
            productId: productId,
            name: p?.name || data.product_name || 'Unknown Product',
            code: p?.code || p?.data?.code || data.product_code || '',
            quantity: li.quantity || data.quantity || 1,
            salesPrice: li.unit_price || data.unit_price || 0,
            discount: li.discount || data.discount || 0,
            total: li.total_price || data.total_price || 0,
            description: li.description || data.description || ''
          };
        });
        setLineItems(freshItems);
      } catch (err) {
        console.error('Failed to sync line items to backend', err);
      }
    }
  };

  const handleLinkForm = async () => {
    if (!selectedFormToLink || linkingForm) return;
    setLinkingForm(true);
    try {
      await apiPut(`/objects/form_inquiry/${selectedFormToLink}`, { campaign_id: recordId }).catch(() => apiPut(`/form_inquiry/${selectedFormToLink}`, { campaign_id: recordId }));
      showToast('Form linked successfully.', 'success');

      // Update local state
      const formToMove = allForms.find(f => String(f.id) === String(selectedFormToLink));
      if (formToMove) {
        setRelatedForms(prev => [...prev, { ...formToMove, campaign_id: recordId }]);
      }
      setShowLinkFormModal(false);
      setSelectedFormToLink('');
    } catch (err) {
      console.error('Error linking form:', err);
      showToast('Failed to link form.', 'error');
    } finally {
      setLinkingForm(false);
    }
  };

  /* Segment & Contact Relationship Handlers */
  const handleOpenAddSegmentContactsModal = () => {
    setShowAddSegmentContactModal(true);
  };

  const handleAddSegmentContactsSubmit = async (contactIds) => {
    if (!contactIds || !contactIds.length) return;
    setAddingContacts(true);
    try {
      const res = await apiPost(`/api/segments/${recordId}/contacts`, {
        contact_ids: contactIds,
      });
      const updatedContacts = res?.data?.contacts || res?.contacts || [];
      if (updatedContacts.length > 0) {
        setSegmentContacts(updatedContacts);
      } else {
        const fresh = await apiGet(`/api/segments/${recordId}/contacts`).catch(() => null);
        if (fresh?.contacts) setSegmentContacts(fresh.contacts);
      }
      if (res?.data?.segment) {
        setRecord((prev) => ({
          ...prev,
          ...res.data.segment,
          data: {
            ...(prev?.data || {}),
            ...(res.data.segment?.data || {}),
          },
        }));
      }
      setShowAddSegmentContactModal(false);
      showToast(`Successfully added ${contactIds.length} contact(s) to segment.`, 'success');
    } catch (err) {
      console.error('Failed to add contacts to segment:', err);
      showToast(err.response?.data?.message || err.message || 'Failed to add contacts to segment.', 'error');
    } finally {
      setAddingContacts(false);
    }
  };

  const handleOpenRemoveSegmentContactModal = (contact) => {
    setContactsToRemoveFromSegment([contact]);
    setContactToRemoveFromSegment(contact);
  };

  const handleOpenBulkRemoveSegmentContactsModal = () => {
    const toRemove = segmentContacts.filter((c) => selectedSegmentContactIds.includes(String(c.id)));
    if (toRemove.length === 0) return;
    setContactsToRemoveFromSegment(toRemove);
    setContactToRemoveFromSegment(toRemove[0]);
  };

  const handleToggleSelectAllSegmentContacts = () => {
    if (selectedSegmentContactIds.length === filteredSegmentContacts.length) {
      setSelectedSegmentContactIds([]);
    } else {
      setSelectedSegmentContactIds(filteredSegmentContacts.map((c) => String(c.id)));
    }
  };

  const handleToggleSelectSegmentContact = (contactId) => {
    const sId = String(contactId);
    setSelectedSegmentContactIds((prev) =>
      prev.includes(sId) ? prev.filter((id) => id !== sId) : [...prev, sId]
    );
  };

  const handleConfirmRemoveSegmentContact = async () => {
    const targets = contactsToRemoveFromSegment || (contactToRemoveFromSegment ? [contactToRemoveFromSegment] : []);
    if (targets.length === 0) return;
    const ids = targets.map((c) => String(c.id));
    setRemovingSegmentContact(true);
    try {
      let res;
      if (ids.length === 1) {
        try {
          res = await apiPost(`/api/segments/${recordId}/contacts/remove`, { contactIds: ids });
        } catch (postErr) {
          res = await apiDelete(`/api/segments/${recordId}/contacts/${ids[0]}`);
        }
      } else {
        res = await apiPost(`/api/segments/${recordId}/contacts/remove`, { contactIds: ids });
      }

      setSegmentContacts((prev) => prev.filter((c) => !ids.includes(String(c.id))));
      setSelectedSegmentContactIds((prev) => prev.filter((id) => !ids.includes(String(id))));

      if (res?.data?.segment || res?.segment) {
        const segObj = res?.data?.segment || res?.segment;
        setRecord((prev) => ({
          ...prev,
          ...segObj,
          data: {
            ...(prev?.data || {}),
            ...(segObj?.data || {}),
          },
        }));
      }
      setContactsToRemoveFromSegment(null);
      setContactToRemoveFromSegment(null);
      showToast(
        ids.length === 1
          ? 'Contact removed from segment.'
          : `Successfully removed ${ids.length} contacts from segment.`,
        'success'
      );
    } catch (err) {
      console.error('Failed to remove contact(s) from segment:', err);
      showToast(err.response?.data?.message || err.message || 'Failed to remove contact(s) from segment.', 'error');
    } finally {
      setRemovingSegmentContact(false);
    }
  };

  const handleExportSegmentContacts = () => {
    if (!segmentContacts || segmentContacts.length === 0) {
      showToast('No contacts available to export from this segment.', 'info');
      return;
    }

    const listToExport = selectedSegmentContactIds.length > 0
      ? segmentContacts.filter((c) => selectedSegmentContactIds.includes(String(c.id)))
      : segmentContacts;

    const headers = ['Contact Name', 'Email', 'Phone', 'Company', 'Title', 'Segment Name', 'Contact ID'];
    const escapeCsv = (val) => {
      const str = String(val !== undefined && val !== null ? val : '').trim();
      return `"${str.replace(/"/g, '""')}"`;
    };

    const segName = record?.name || record?.data?.name || 'Segment';
    const csvRows = [headers.map(escapeCsv).join(',')];

    listToExport.forEach((ct) => {
      const name = ct.name || `${ct.first_name || ''} ${ct.last_name || ''}`.trim() || 'Unnamed Contact';
      const email = ct.email || ct.data?.email || '';
      const phone = ct.phone || ct.data?.phone || ct.mobile || '';
      const company = ct.company_name || ct.data?.company_name || '';
      const title = ct.title || ct.data?.title || '';
      const id = ct.id || '';

      csvRows.push([name, email, phone, company, title, segName, id].map(escapeCsv).join(','));
    });

    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSegName = segName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    link.setAttribute('href', url);
    link.setAttribute('download', `${safeSegName}_contacts_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      selectedSegmentContactIds.length > 0
        ? `Successfully exported ${listToExport.length} selected contact(s) to CSV.`
        : `Successfully exported ${listToExport.length} contact(s) to CSV.`,
      'success'
    );
  };

  const handleClose = () => (onClose ? onClose() : navigate(`/workspace/object/${objectTypeId}`));
  const handleEditClick = () => {
    if (onEdit) return onEdit();
    navigate(`/workspace/object/${objectTypeId}/${recordId}/edit`);
  };

  const pluralize = (word) => {
    if (!word) return word;
    const lower = String(word).toLowerCase();
    if (lower.endsWith('y') && !lower.endsWith('ay') && !lower.endsWith('ey') && !lower.endsWith('iy') && !lower.endsWith('oy') && !lower.endsWith('uy')) {
      return `${lower.slice(0, -1)}ies`;
    }
    if (lower.endsWith('s')) return lower;
    return `${lower}s`;
  };

  const fillRequiredFields = (objectType, payload = {}, extras = {}) => {
    const meta = objectTypes?.[objectType];
    if (!meta?.fields || !Array.isArray(meta.fields)) return { ...payload, ...extras };

    const result = { ...payload, ...extras };
    const rawComp = String(record?.company_name || record?.company || record?.account || '').trim();
    const companyName = (!isUuid(rawComp) && rawComp) ? rawComp : (record?.name ? `${record.name} Company` : 'New Company');
    const contactName = String(record?.name || `${record?.first_name || ''} ${record?.last_name || ''}`.trim() || record?.email || 'Contact').trim();

    for (const field of meta.fields) {
      if (!field.required) continue;
      const key = field.name;
      const value = result[key];
      if (value !== undefined && String(value).trim() !== '') continue;

      switch (key) {
        case 'name':
        case 'company_name':
        case 'account_name':
          result[key] = result.name || companyName;
          break;
        case 'title':
          result[key] = result.title || result.name || companyName;
          break;
        case 'profit':
          result.profit = record?.profit ?? record?.amount ?? 0;
          break;
        case 'amount':
          result.amount = record?.amount ?? 0;
          break;
        case 'industry':
          result.industry = record?.industry || record?.company_industry || 'General';
          break;
        case 'website':
          result.website = record?.website || record?.web || `https://www.${companyName.replace(/\s+/g, '').toLowerCase()}.com`;
          break;
        case 'phone':
          result.phone = result.phone || result.mobile || record?.phone || record?.mobile || '0000000000';
          break;
        case 'email':
          result.email = record?.email || record?.email_address || `${contactName.replace(/\s+/g, '.').toLowerCase()}@example.com`;
          break;
        case 'company_id':
        case 'company':
          result[key] = extras.companyId || result.company_id || result.company || undefined;
          break;
        case 'contact_id':
        case 'contact':
          result[key] = extras.contactId || result.contact_id || result.contact || undefined;
          break;
        default:
          if (key.endsWith('_id') && key.includes('company')) {
            result[key] = extras.companyId || result[key] || undefined;
          } else if (key.endsWith('_id') && key.includes('contact')) {
            result[key] = extras.contactId || result[key] || undefined;
          } else if (key.endsWith('_id') && key.includes('deal')) {
            result[key] = extras.dealId || result[key] || undefined;
          }
          break;
      }
    }

    return result;
  };

  const createObjectRecord = async (baseType, payload) => {
    const candidates = [
      baseType,
      pluralize(baseType),
      `${baseType}__c`,
      `${pluralize(baseType)}__c`,
      baseType === 'company' ? 'account' : null,
      baseType === 'company' ? 'accounts' : null,
      baseType === 'contact' ? 'person' : null,
      baseType === 'contact' ? 'people' : null,
      baseType === 'deal' ? 'opportunity' : null,
      baseType === 'deal' ? 'opportunities' : null,
    ].filter(Boolean);

    let firstError = null;
    for (const candidate of candidates) {
      const paths = [`/objects/${candidate}`, `/${candidate}`];
      for (const path of paths) {
        try {
          const res = await apiPost(path, payload);
          return res?.data || res;
        } catch (err) {
          if (!firstError) firstError = { path, message: err.message, status: err.status, data: err.data };
          continue;
        }
      }
    }

    const errMsg = firstError
      ? `Unable to create record. Tried ${candidates.join(', ')}. First failure: ${firstError.path} => ${firstError.message}`
      : `Unable to create record for candidates: ${candidates.join(', ')}`;
    throw new Error(errMsg);
  };

  const currentLeadStatus = String(record?.status || record?.data?.status || record?.stage || record?.data?.stage || '').toLowerCase();
  const isAlreadyConverted = currentLeadStatus === 'converted' || Boolean(record?.is_converted) || Boolean(record?.data?.is_converted);

  const companyPerm = permissions ? (permissions['company'] || permissions['companies']) : null;
  const contactPerm = permissions ? (permissions['contact'] || permissions['contacts']) : null;
  const dealPerm = permissions ? (permissions['deal'] || permissions['deals']) : null;

  const canUpdateLead = objPerm ? (objPerm.canUpdate !== false && objPerm.canEdit !== false) : true;
  const canCreateCompany = companyPerm ? companyPerm.canCreate !== false : true;
  const canCreateContact = contactPerm ? contactPerm.canCreate !== false : true;
  const canCreateDeal = dealPerm ? dealPerm.canCreate !== false : true;

  const handleOpenConvertModal = () => {
    if (!record || converting) return;

    if (isAlreadyConverted) {
      showToast('This Lead has already been converted into a Company, Contact, and Deal.', 'error');
      return;
    }

    if (!canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal) {
      const missing = [];
      if (!canUpdateLead) missing.push('Edit Lead');
      if (!canCreateCompany) missing.push('Create Company');
      if (!canCreateContact) missing.push('Create Contact');
      if (!canCreateDeal) missing.push('Create Deal');
      showToast(`Access Denied: You lack required permissions (${missing.join(', ')}) to convert this Lead.`, 'error');
      return;
    }

    setConvertError(null);
    setShowConvertModal(true);
  };

  const executeConvertLead = async () => {
    if (!record || converting) return;

    setConverting(true);
    setConvertError(null);

    // Track newly created record IDs for automatic rollback if conversion fails midway
    let createdNewCompanyId = null;
    let createdNewContactId = null;
    let createdNewDealId = null;

    try {
      // Pre-flight Permission Checks
      if (!canUpdateLead) throw new Error('Access Denied: You do not have permission to edit/update Lead records.');
      if (!canCreateCompany) throw new Error('Access Denied: You do not have permission to create Company records.');
      if (!canCreateContact) throw new Error('Access Denied: You do not have permission to create Contact records.');
      if (!canCreateDeal) throw new Error('Access Denied: You do not have permission to create Deal records.');

      // Step 1: Resolve Company ID and Company Name
      let companyId = null;
      let actualCompanyName = '';

      // Extract raw values from Lead supporting case variants
      const getVal = (keys) => {
        for (const k of keys) {
          if (record[k] !== undefined && record[k] !== null && String(record[k]).trim() !== '') return record[k];
          if (record.data && record.data[k] !== undefined && record.data[k] !== null && String(record.data[k]).trim() !== '') return record.data[k];
        }
        return '';
      };

      const leadCompanyRawValue = getVal(['company_id', 'Company_id', 'company', 'Company', 'account', 'Account', 'parent_id']);
      const rawCompanyNameStr = getVal(['company_name', 'Company_name', 'company', 'Company', 'account', 'Account']);

      // Resolve explicit human-readable text company name (non-UUID)
      let extractedCompanyName = '';
      if (!isUuid(rawCompanyNameStr) && String(rawCompanyNameStr).trim()) {
        extractedCompanyName = String(rawCompanyNameStr).trim();
      } else if (!isUuid(leadCompanyRawValue) && String(leadCompanyRawValue).trim()) {
        extractedCompanyName = String(leadCompanyRawValue).trim();
      } else if (parentCompany?.name && !isUuid(parentCompany.name)) {
        extractedCompanyName = String(parentCompany.name).trim();
      }

      const isRawValueUuid = isUuid(leadCompanyRawValue);
      let referencedCompanyId = isRawValueUuid ? leadCompanyRawValue : null;
      let referencedCompanyName = '';
      let isReferencedCompanyMatch = false;

      // If raw company reference is a UUID, fetch referenced Company and verify name match
      if (referencedCompanyId) {
        try {
          let compRec = lookupMap?.companies?.[referencedCompanyId] || lookupMap?.all?.[referencedCompanyId];
          if (!compRec) {
            const res = await apiGet(`/objects/company/${referencedCompanyId}`).catch(() => apiGet(`/company/${referencedCompanyId}`));
            compRec = res?.data || res;
          }
          if (compRec) {
            referencedCompanyName = compRec.name || compRec.data?.name || compRec.company_name || compRec.data?.company_name || '';
          }
        } catch (e) {
          console.warn('[ConvertLead] Error fetching referenced company by UUID:', referencedCompanyId, e);
        }

        if (referencedCompanyName && !isUuid(referencedCompanyName)) {
          if (!extractedCompanyName || extractedCompanyName.toLowerCase() === referencedCompanyName.toLowerCase()) {
            isReferencedCompanyMatch = true;
            companyId = referencedCompanyId;
            actualCompanyName = referencedCompanyName;
            console.log('[ConvertLead] Reusing referenced Company by UUID (matched name):', companyId, actualCompanyName);
          } else {
            console.warn(`[ConvertLead] MISMATCH DETECTED! Lead company name '${extractedCompanyName}' does NOT match referenced Company '${referencedCompanyName}' (${referencedCompanyId}). Ignoring stale UUID!`);
          }
        }
      }

      // If companyId is not resolved yet, use extractedCompanyName to search existing or create new Company
      if (!companyId && extractedCompanyName) {
        try {
          const listRes = await apiGet(`/objects/company?search=${encodeURIComponent(extractedCompanyName)}`).catch(() => apiGet(`/company?search=${encodeURIComponent(extractedCompanyName)}`));
          const existingComps = Array.isArray(listRes?.data) ? listRes.data : (Array.isArray(listRes) ? listRes : []);
          const matchedComp = existingComps.find(c => {
            const cName = String(c.name || c.data?.name || c.company_name || '').trim().toLowerCase();
            return cName === extractedCompanyName.toLowerCase() && isUuid(c.id);
          });

          if (matchedComp) {
            companyId = matchedComp.id;
            actualCompanyName = matchedComp.name || matchedComp.data?.name || extractedCompanyName;
            console.log('[ConvertLead] Reusing existing Company by exact name match:', companyId, actualCompanyName);
          }
        } catch (e) {
          console.warn('[ConvertLead] Search existing company by name failed:', e);
        }

        if (!companyId) {
          // Create new Company record
          const companyPayload = fillRequiredFields('company', {
            name: extractedCompanyName,
            company_name: extractedCompanyName,
            industry: record.industry || record.data?.industry || record.company_industry || null,
            phone: record.phone || record.data?.phone || record.mobile || null,
            website: record.website || record.data?.website || record.web || null,
          });

          console.log('[ConvertLead] Creating new Company with payload:', companyPayload);
          const companyRecord = await createObjectRecord('company', companyPayload);
          companyId = companyRecord?.id || companyRecord?._id || companyRecord?.company_id || null;

          if (!companyId || !isUuid(companyId)) {
            throw new Error('Failed to create Company during Lead conversion.');
          }
          createdNewCompanyId = companyId;
          actualCompanyName = companyRecord?.name || companyRecord?.data?.name || extractedCompanyName;
          console.log('[ConvertLead] Created new Company:', companyId, actualCompanyName);
        }
      }

      // Guard: Restrict Lead Conversion if Company Name is empty
      if (!actualCompanyName && !extractedCompanyName) {
        throw new Error('Company Name is required to convert a Lead into a Company, Contact, and Deal. Please edit this Lead and provide a Company Name before converting.');
      }

      // Output Diagnostic Logging
      console.log('[ConvertLead] Company Resolution Diagnostics:', {
        leadCompanyRawValue,
        extractedCompanyName,
        isRawValueUuid,
        referencedCompanyId,
        referencedCompanyName,
        isReferencedCompanyMatch,
        finalResolvedCompanyId: companyId,
        finalResolvedCompanyName: actualCompanyName,
      });

      // Step 2: Resolve Contact Name
      const leadFirstName = String(record.first_name || record.data?.first_name || '').trim();
      const leadLastName = String(record.last_name || record.data?.last_name || '').trim();
      let contactName = `${leadFirstName} ${leadLastName}`.trim();
      if (!contactName) {
        const rawLeadName = String(record.name || record.data?.name || '').trim();
        contactName = (!isUuid(rawLeadName) && rawLeadName) ? rawLeadName : (record.email || record.data?.email || 'Contact').split('@')[0];
      }

      // Construct Contact Payload with explicit company lookup references
      const contactPayload = fillRequiredFields('contact', {
        name: contactName,
        first_name: leadFirstName || contactName.split(' ')[0] || contactName,
        last_name: leadLastName || contactName.split(' ').slice(1).join(' ') || '',
        email: record.email || record.data?.email || record.email_address || null,
        phone: record.phone || record.data?.phone || record.mobile || null,
        title: record.title || record.data?.title || null,
        ...(companyId && isUuid(companyId) ? { company: companyId, company_id: companyId, Company: companyId, company_name: actualCompanyName } : {}),
      }, { companyId: companyId && isUuid(companyId) ? companyId : undefined });

      console.log('[ConvertLead] Creating Contact with payload:', contactPayload);
      const contactRecord = await createObjectRecord('contact', contactPayload);
      const contactId = contactRecord?.id || contactRecord?._id || contactRecord?.contact_id || null;

      if (!contactId || !isUuid(contactId)) {
        throw new Error('Failed to create Contact during Lead conversion.');
      }
      createdNewContactId = contactId;
      console.log('[ConvertLead] Created Contact:', contactId, contactName);

      // Step 3: Resolve Deal Name
      const explicitDealName = String(record.deal_name || record.data?.deal_name || record.deal_title || record.data?.deal_title || '').trim();
      let dealName = (!isUuid(explicitDealName) && explicitDealName) ? explicitDealName : '';
      if (!dealName) {
        if (actualCompanyName) {
          dealName = actualCompanyName;
        } else if (contactName) {
          dealName = contactName;
        } else {
          dealName = 'New Deal';
        }
      }

      // Construct Deal Payload with explicit company & contact lookup references
      const dealPayload = fillRequiredFields('deal', {
        name: dealName,
        amount: record.amount || record.data?.amount || record.value || null,
        stage: 'Qualification',
        status: 'New',
        contact: contactId,
        contact_id: contactId,
        contact_name: contactName,
        ...(companyId && isUuid(companyId) ? { company: companyId, company_id: companyId, Company: companyId, company_name: actualCompanyName } : {}),
      }, { companyId: companyId && isUuid(companyId) ? companyId : undefined, contactId });

      console.log('[ConvertLead] Creating Deal with payload:', dealPayload);
      const dealRecord = await createObjectRecord('deal', dealPayload);
      const dealId = dealRecord?.id || dealRecord?._id || dealRecord?.deal_id || null;

      if (!dealId || !isUuid(dealId)) {
        throw new Error('Failed to create Deal during Lead conversion.');
      }
      createdNewDealId = dealId;
      console.log('[ConvertLead] Created Deal:', dealId, dealName);

      // Update Lead Status to Converted with linked references
      const leadPayload = {
        status: 'Converted',
        stage: 'Converted',
        contact_id: contactId,
        contact: contactId,
        contact_name: contactName,
        converted_deal_id: dealId,
        deal_id: dealId,
        deal: dealId,
        ...(companyId && isUuid(companyId) ? { company_id: companyId, company: companyId, company_name: actualCompanyName } : {}),
      };
      await apiPut(`/objects/${objectTypeId}/${recordId}`, leadPayload).catch(() => apiPut(`/${objectTypeId}/${recordId}`, leadPayload));

      setRecord((prev) => ({ ...prev, ...leadPayload }));
      setShowConvertModal(false);

      if (dealId) {
        navigate(`/workspace/object/deal/${dealId}`);
      } else if (companyId) {
        navigate(`/workspace/object/company/${companyId}`);
      }
    } catch (err) {
      console.error('[ConvertLead] Conversion failed:', err);
      // Clean up any newly created records if conversion fails midway to prevent orphaned records in DB
      if (createdNewDealId) {
        await apiDelete(`/objects/deal/${createdNewDealId}`).catch(() => apiDelete(`/deals/${createdNewDealId}`)).catch(() => null);
      }
      if (createdNewContactId) {
        await apiDelete(`/objects/contact/${createdNewContactId}`).catch(() => apiDelete(`/contacts/${createdNewContactId}`)).catch(() => null);
      }
      if (createdNewCompanyId) {
        await apiDelete(`/objects/company/${createdNewCompanyId}`).catch(() => apiDelete(`/companies/${createdNewCompanyId}`)).catch(() => null);
      }
      setConvertError(err.message || 'Lead conversion failed.');
    } finally {
      setConverting(false);
    }
  };

  const rawEffectiveFields = fields.length > 0 ? fields : (rawMeta?.fields || []);

  const objDetailApiName = String(rawMeta?.api_name || objectTypeId || '').toLowerCase();
  const isDealObj = objDetailApiName.includes('deal') || String(objectTypeId).toLowerCase().includes('deal');

  const readableFields = rawEffectiveFields.filter((f) => {
    const fNameLower = String(f.name || f.api_name || '').toLowerCase();
    if (isDealObj && fNameLower === 'status') return false;
    const fp = permissions?.fieldPermissions?.[f.id];
    const canRead = f.canRead !== undefined ? f.canRead : (fp ? fp.canRead !== false : true);
    return canRead !== false;
  });

  const meta = {
    displayName: rawMeta?.displayName || (objectTypeId ? objectTypeId.charAt(0).toUpperCase() + objectTypeId.slice(1).replace(/s$/, '') : 'Record'),
    pluralDisplayName: rawMeta?.pluralDisplayName || (objectTypeId ? objectTypeId.charAt(0).toUpperCase() + objectTypeId.slice(1) : 'Records'),
    fields: readableFields,
  };

  const isAlreadyConvertedLead = cleanObjKey.includes('lead') && (currentLeadStatus === 'converted' || Boolean(record?.is_converted) || Boolean(record?.data?.is_converted));

  const roleVal = String(
    currentUser?.role?.name ||
    currentUser?.role?.title ||
    currentUser?.role_name ||
    currentUser?.roleName ||
    currentUser?.role_title ||
    currentUser?.role ||
    ''
  ).toLowerCase();
  const isSystemAdmin = roleVal.includes('admin') || roleVal.includes('administrator') || currentUser?.is_admin === true || currentUser?.isAdmin === true;
  const isAdmin = isSystemAdmin;

  const canDeleteRecord = objPerm
    ? ((objPerm.canDelete === true || objPerm.can_delete === true) && !isAlreadyConvertedLead)
    : (isSystemAdmin && !isAlreadyConvertedLead);

  const canUpdateRecord = objPerm
    ? ((objPerm.canUpdate === true || objPerm.can_update === true) && objPerm.canEdit !== false)
    : isSystemAdmin;

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState(false);
  const [deleteRecordError, setDeleteRecordError] = useState(null);



  const confirmDeleteDetailPageRecord = async () => {
    if (!canDeleteRecord) {
      const msg = "You don't have permission to delete this record.";
      setDeleteRecordError(msg);
      showToast(msg, 'error');
      return;
    }
    setDeletingRecord(true);
    setDeleteRecordError(null);
    try {
      await apiDelete(`/objects/${objectTypeId}/${recordId}`);
      setShowDeleteModal(false);
      handleClose();
    } catch (err) {
      console.error('Delete record error:', err);
      const msg = err?.response?.data?.message || err?.message || "You don't have permission to delete this record.";
      setDeleteRecordError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingRecord(false);
    }
  };

  const pageWrap = {
    background: C.canvasGrad,
    minHeight: '100%',
    padding: '14px 24px 28px',
  };

  if (loading) {
    return (
      <div style={{ ...pageWrap, display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, color: C.dim }}>
          <div style={{
            width: 34, height: 34, borderRadius: '50%',
            border: '3px solid rgba(99,102,241,.2)', borderTopColor: C.indigo,
            animation: 'dp-spin 0.8s linear infinite',
          }} />
          <span style={{ fontSize: 14, fontWeight: 600 }}>Loading record details…</span>
        </div>
        <style>{`@keyframes dp-spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (permissions && (!objPerm || objPerm.canRead === false)) {
    return <AccessDenied moduleName={objectTypeId} />;
  }

  if (!record) {
    return (
      <div style={{ ...pageWrap, display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div style={{
          textAlign: 'center', padding: '48px 40px', borderRadius: 22, background: C.card,
          border: `1px solid ${C.border}`, boxShadow: '0 18px 40px -26px rgba(20,26,50,.35)',
        }}>
          <p style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: C.text }}>Record not found.</p>
          <button
            onClick={handleClose}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px',
              borderRadius: 12, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 700,
              color: '#fff', background: C.primaryGrad,
            }}
          >
            <ArrowLeft size={16} /> Back to {meta.pluralDisplayName}
          </button>
        </div>
      </div>
    );
  }

  /* ── Fully Dynamic Field Value Lookup from Universal Table Record ── */
  const getRecordValue = (fName, rec) => {
    if (!rec || !fName) return undefined;

    const isCompanyRec = String(objectTypeId || '').toLowerCase().includes('company') || String(objectTypeId || '').toLowerCase().includes('account');

    const aliasesMap = {
      name: ['name', 'company_name', 'account_name', 'title', 'subject', 'display_name'],
      company_name: isCompanyRec ? ['company_name', 'name', 'account_name', 'company'] : ['company_name', 'account_name', 'company'],
      account_name: isCompanyRec ? ['account_name', 'company_name', 'name'] : ['account_name', 'company_name'],
      title: ['title', 'job_title', 'designation'],
      job_title: ['job_title', 'title', 'designation'],
      role: ['role', 'designation'],
      designation: ['designation', 'role', 'job_title', 'title'],
      phone: ['phone', 'work_phone', 'phone_number', 'mobile', 'tel'],
      work_phone: ['work_phone', 'phone', 'phone_number', 'mobile', 'tel'],
      address: ['address', 'country', 'city', 'state', 'location', 'billing_address', 'shipping_address', 'street'],
      country: ['country', 'address', 'city', 'location'],
      number_of_employees: ['number_of_employees', 'company_size', 'employee_count', 'employees', 'num_employees'],
      company_size: ['company_size', 'number_of_employees', 'employee_count', 'employees', 'num_employees'],
      lead_source: ['lead_source', 'source'],
      source: ['source', 'lead_source'],
      billing_address: ['billing_address', 'address', 'billing_street', 'street'],
      shipping_address: ['shipping_address', 'address', 'shipping_street', 'street'],
    };

    const searchKeys = aliasesMap[(fName || '').toLowerCase()] || [fName];

    for (const key of searchKeys) {
      if (rec[key] !== undefined && rec[key] !== null && rec[key] !== '' && !isUuid(rec[key])) {
        return rec[key];
      }
      if (rec.data && typeof rec.data === 'object' && rec.data[key] !== undefined && rec.data[key] !== null && rec.data[key] !== '' && !isUuid(rec.data[key])) {
        return rec.data[key];
      }
    }

    for (const key of searchKeys) {
      const targetClean = String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
      const sources = [rec, rec.data || {}];

      for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        for (const [k, v] of Object.entries(src)) {
          if (k === 'data') continue;
          const kClean = String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
          if (kClean === targetClean && v !== undefined && v !== null && v !== '' && !isUuid(v)) {
            return v;
          }
        }
      }
    }

    // Fallback: If only a raw UUID or ID value exists for an ID field lookup, return it
    for (const key of searchKeys) {
      if (rec[key] !== undefined && rec[key] !== null && rec[key] !== '') return rec[key];
      if (rec.data && typeof rec.data === 'object' && rec.data[key] !== undefined && rec.data[key] !== null && rec.data[key] !== '') {
        return rec.data[key];
      }
    }

    return undefined;
  };

  /* Derive titles & subtitles with UUID filtering */
  const getHumanTitle = (rec) => {
    if (!rec) return meta.displayName || 'Record';

    const candidates = [
      getRecordValue('name', rec),
      getRecordValue('company_name', rec),
      getRecordValue('account_name', rec),
      getRecordValue('title', rec),
      getRecordValue('subject', rec),
      getRecordValue('display_name', rec),
      rec.name,
      rec.company_name,
      rec.account_name,
      rec.title,
      rec.subject,
      rec.display_name,
      rec.data?.name,
      rec.data?.company_name,
      rec.data?.account_name,
      rec.data?.title,
      rec.data?.display_name,
    ];

    for (const item of candidates) {
      if (item && typeof item === 'string' && !isUuid(item) && item.trim() !== '') {
        return item.trim();
      }
    }

    const fn = getRecordValue('first_name', rec) || rec.first_name || rec.data?.first_name || '';
    const ln = getRecordValue('last_name', rec) || rec.last_name || rec.data?.last_name || '';
    const full = `${fn} ${ln}`.trim();
    if (full && !isUuid(full)) return full;

    return meta.displayName || 'Record';
  };

  const recordTitle = getHumanTitle(record);

  const subtitleField = meta.fields?.find((f) => f.name === 'email' || f.name === 'company' || f.name === 'company_name' || f.name === 'account');
  let rawSubtitleVal = subtitleField
    ? getRecordValue(subtitleField.name, record)
    : (record.email || record.company_name || getRecordValue('email', record) || getRecordValue('company', record) || '');
  if (rawSubtitleVal && typeof rawSubtitleVal === 'object') {
    rawSubtitleVal = rawSubtitleVal.name || rawSubtitleVal.company_name || rawSubtitleVal.display_name || '';
  }
  let subtitleVal = isUuid(rawSubtitleVal)
    ? formatLookupValue(subtitleField?.name || 'company', rawSubtitleVal, record, currentUser, organization, company, lookupMap)
    : String(rawSubtitleVal || '');
  if (subtitleVal === '—' || isUuid(subtitleVal)) subtitleVal = '';

  const emailField = meta.fields?.find((f) => f.type === 'email');
  const emailVal = emailField ? getRecordValue(emailField.name, record) : (record.email || getRecordValue('email', record));

  /* ── Render Field Value ── */
  const renderFieldValue = (f) => {
    const val = getRecordValue(f.name, record);
    const fNameLower = (f.name || '').toLowerCase();

    if (f.type === 'picklist' || fNameLower === 'status' || fNameLower === 'stage') {
      return statusBadge(val);
    }

    /* Direct Numeric Field Handling */
    if (f.type === 'number') {
      if (val !== undefined && val !== null && val !== '') {
        const numVal = Number(val);
        return <span style={{ fontWeight: 600, color: C.text }}>{!isNaN(numVal) ? numVal.toLocaleString() : String(val)}</span>;
      }
      return <span style={{ fontWeight: 600, color: C.dim }}>—</span>;
    }

    if (fNameLower.includes('amount') || f.type === 'currency' || fNameLower.includes('revenue') || fNameLower.includes('value')) {
      const targetVal = val !== undefined && val !== null && val !== '' ? val : (record?.amount ?? (grandTotalAmount > 0 ? grandTotalAmount : undefined));
      const numVal = Number(targetVal);
      if (!isNaN(numVal) && targetVal !== null && targetVal !== undefined && targetVal !== '') {
        return <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '1.05rem' }}>${numVal.toLocaleString()}</span>;
      }
    }

    /* Owner / Created By / User Lookups */
    if (f.type === 'user' || fNameLower.includes('owner') || fNameLower.includes('created_by') || fNameLower.includes('updated_by')) {
      const ownerVal = formatLookupValue(f.name, val, record, currentUser, organization, company, lookupMap);
      const hasVal = ownerVal && ownerVal !== '—';
      if (hasVal) {
        return (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontWeight: 600, color: C.text }}>
            {smallAvatar(String(ownerVal), 26)}
            {ownerVal}
          </span>
        );
      }
      return <span style={{ color: C.dim }}>—</span>;
    }

    /* Universal Multi-Record or Array Relationship Rendering */
    let arrayCandidate = null;
    if (Array.isArray(val)) {
      arrayCandidate = val;
    } else if (typeof val === 'string' && (val.includes(';') || (val.includes(',') && val.split(',').some(isUuid)))) {
      arrayCandidate = val.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    }

    if (arrayCandidate) {
      if (arrayCandidate.length === 0) return <span style={{ color: C.dim }}>—</span>;
      const isContactRel = fNameLower.includes('contact') || f.target === 'contact' || f.target === 'Contact';
      const isCompanyRel = fNameLower.includes('company') || f.target === 'company' || f.target === 'Company';
      const isSegmentRel = fNameLower.includes('segment') || f.target === 'segment' || f.target === 'Segment';

      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {arrayCandidate.map((item, idx) => {
            const strItem = String(item).trim();
            if (isUuid(strItem)) {
              if (isContactRel || lookupMap.contacts?.[strItem]) {
                const contObj = lookupMap.contacts?.[strItem] || lookupMap.all?.[strItem];
                const name = contObj?.name || `${contObj?.first_name || ''} ${contObj?.last_name || ''}`.trim() || formatLookupValue(f.name, strItem, record, currentUser, organization, company, lookupMap);
                const isPrimary = String(strItem) === String(record?.secondary_parent_id || record?.contact_id || primaryContact?.id);
                return (
                  <Link
                    key={idx}
                    to={`/workspace/object/contact/${strItem}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 700,
                      color: C.indigo,
                      textDecoration: 'none',
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: isPrimary ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.06)',
                      border: isPrimary ? '1px solid rgba(99,102,241,0.3)' : '1px solid transparent',
                      fontSize: '0.85rem',
                      transition: 'all .15s ease',
                    }}
                  >
                    <User size={13} />
                    {name && name !== '—' && !isUuid(name) ? name : strItem.slice(0, 8)}
                    {isPrimary && (
                      <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#ede9fe', color: '#6d28d9', fontWeight: 800 }}>
                        Primary
                      </span>
                    )}
                    <ExternalLink size={11} style={{ opacity: 0.7 }} />
                  </Link>
                );
              }

              if (isCompanyRel || lookupMap.companies?.[strItem]) {
                const compObj = lookupMap.companies?.[strItem] || lookupMap.all?.[strItem];
                const name = compObj?.name || compObj?.company_name || formatLookupValue(f.name, strItem, record, currentUser, organization, company, lookupMap);
                const isPrimary = String(strItem) === String(record?.parent_id || record?.company_id || parentCompany?.id);
                return (
                  <Link
                    key={idx}
                    to={`/workspace/object/company/${strItem}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 700,
                      color: C.indigo,
                      textDecoration: 'none',
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: isPrimary ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.06)',
                      border: isPrimary ? '1px solid rgba(99,102,241,0.3)' : '1px solid transparent',
                      fontSize: '0.85rem',
                      transition: 'all .15s ease',
                    }}
                  >
                    <Building2 size={13} />
                    {name && name !== '—' && !isUuid(name) ? name : strItem.slice(0, 8)}
                    {isPrimary && (
                      <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#ede9fe', color: '#6d28d9', fontWeight: 800 }}>
                        Primary
                      </span>
                    )}
                    <ExternalLink size={11} style={{ opacity: 0.7 }} />
                  </Link>
                );
              }

              if (isSegmentRel || lookupMap.segments?.[strItem]) {
                const segObj = lookupMap.segments?.[strItem] || lookupMap.all?.[strItem] || (associatedSegments || []).find((s) => s.id === strItem);
                const name = segObj?.name || segObj?.display_name || strItem.slice(0, 8);
                return (
                  <Link
                    key={idx}
                    to={`/workspace/object/segment/${strItem}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 700,
                      color: C.indigo,
                      textDecoration: 'none',
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: 'rgba(99,102,241,0.08)',
                      border: '1px solid rgba(99,102,241,0.2)',
                      fontSize: '0.85rem',
                      transition: 'all .15s ease',
                    }}
                  >
                    <Layers size={13} />
                    {name && name !== '—' && !isUuid(name) ? name : strItem.slice(0, 8)}
                    <ExternalLink size={11} style={{ opacity: 0.7 }} />
                  </Link>
                );
              }

              const resolvedName = formatLookupValue(f.name, strItem, record, currentUser, organization, company, lookupMap);
              return (
                <span
                  key={idx}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 8px',
                    borderRadius: 6,
                    background: '#f1f5f9',
                    color: C.text,
                    fontSize: '0.85rem',
                    fontWeight: 600,
                  }}
                >
                  {resolvedName && resolvedName !== '—' && !isUuid(resolvedName) ? resolvedName : strItem.slice(0, 8)}
                </span>
              );
            }

            return (
              <span
                key={idx}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: '#f1f5f9',
                  color: C.text,
                  fontSize: '0.85rem',
                  fontWeight: 600,
                }}
              >
                {strItem}
              </span>
            );
          })}
        </div>
      );
    }

    /* Company / Account Lookup Field (Strict Metadata Checks) */
    const isCompanyLookup = f.type === 'lookup' && (
      f.target === 'company' ||
      f.target === 'Company' ||
      fNameLower === 'company' ||
      fNameLower === 'company_id' ||
      fNameLower === 'parent_id' ||
      (f.lookup_target_object_type_id && (
        lookupMap.companies?.[f.lookup_target_object_type_id]
      ))
    );

    if (isCompanyLookup || ((fNameLower === 'company' || fNameLower === 'company_id') && f.type !== 'text' && f.type !== 'number')) {
      const compId = isUuid(val) ? val : (record.company_id || record.Company_id || record.company || record.Company || record.parent_id || record.data?.company || record.data?.Company);
      const companyVal = formatLookupValue(f.name, compId || val, record, currentUser, organization, company, lookupMap);
      const targetId = isUuid(compId) ? compId : (parentCompany ? parentCompany.id : null);

      let displayCompanyText = companyVal;
      if (!displayCompanyText || isUuid(displayCompanyText) || displayCompanyText === '—') {
        displayCompanyText = parentCompany?.name || parentCompany?.data?.name || record?.company_name || record?.data?.company_name || (typeof record?.company === 'string' && !isUuid(record.company) ? record.company : null) || '—';
      }

      if (targetId && displayCompanyText && displayCompanyText !== '—') {
        return (
          <Link
            to={`/workspace/object/company/${targetId}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontWeight: 700,
              color: C.indigo,
              textDecoration: 'none',
              padding: '2px 8px',
              borderRadius: 6,
              background: 'rgba(99,102,241,0.08)',
              transition: 'all .15s ease',
            }}
          >
            <Building2 size={15} />
            {displayCompanyText}
            <ExternalLink size={13} style={{ opacity: 0.7 }} />
          </Link>
        );
      }
      return <span style={{ fontWeight: 600, color: C.text }}>{displayCompanyText}</span>;
    }

    /* Contact Lookup Field (Strict Metadata Checks) */
    const isContactLookup = f.type === 'lookup' && (
      f.target === 'contact' ||
      f.target === 'Contact' ||
      fNameLower === 'contact' ||
      fNameLower === 'contact_id' ||
      fNameLower === 'secondary_parent_id'
    );

    if (isContactLookup || ((fNameLower === 'contact' || fNameLower === 'contact_id') && f.type !== 'text' && f.type !== 'number')) {
      const contactIdVal = isUuid(val) ? val : (record.contact_id || record.Contact_id || record.contact || record.Contact || record.secondary_parent_id || record.data?.contact || record.data?.Contact);
      const contactVal = formatLookupValue(f.name, contactIdVal || val, record, currentUser, organization, company, lookupMap);
      const targetId = isUuid(contactIdVal) ? contactIdVal : (primaryContact ? primaryContact.id : null);

      let displayContactText = contactVal;
      if (!displayContactText || isUuid(displayContactText) || displayContactText === '—') {
        displayContactText = primaryContact?.name || primaryContact?.data?.name || record?.contact_name || record?.data?.contact_name || (typeof record?.contact === 'string' && !isUuid(record.contact) ? record.contact : null) || '—';
      }

      if (targetId && displayContactText && displayContactText !== '—') {
        return (
          <Link
            to={`/workspace/object/contact/${targetId}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontWeight: 700,
              color: C.indigo,
              textDecoration: 'none',
              padding: '2px 8px',
              borderRadius: 6,
              background: 'rgba(99,102,241,0.08)',
              transition: 'all .15s ease',
            }}
          >
            <User size={15} />
            {displayContactText}
            <ExternalLink size={13} style={{ opacity: 0.7 }} />
          </Link>
        );
      }
      return <span style={{ fontWeight: 600, color: C.text }}>{displayContactText}</span>;
    }

    if (f.type === 'datetime' || f.type === 'timestamp' || fNameLower.includes('created_at') || fNameLower.includes('updated_at')) {
      return <span style={{ fontWeight: 600, color: C.text }}>{formatDateValue(val, true)}</span>;
    }
    if (f.type === 'date' || fNameLower.includes('date')) {
      return <span style={{ fontWeight: 600, color: C.text }}>{formatDateValue(val, false)}</span>;
    }

    if (f.type === 'email' && val) {
      return (
        <a href={`mailto:${val}`} style={{ fontWeight: 600, color: C.indigo, textDecoration: 'none' }}>
          {String(val)}
        </a>
      );
    }
    if (val && ((isUrlField(f.name, f.type) && isUrlValue(String(val))) || /^(https?:\/\/|www\.)/i.test(String(val).trim()))) {
      return renderUrlLink(val);
    }

    if (f.type === 'address' || fNameLower.includes('address') || fNameLower.includes('street')) {
      if (!val || val === '—') return <span style={{ fontWeight: 600, color: C.dim }}>—</span>;
      const addrStr = String(val).trim();
      const encodedMaps = encodeURIComponent(addrStr);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 600, color: C.text, whiteSpace: 'pre-line', lineHeight: 1.45 }}>{addrStr}</span>
          <a
            href={`https://maps.google.com/?q=${encodedMaps}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.76rem', color: C.indigo, fontWeight: 700, textDecoration: 'none', marginTop: 2 }}
          >
            <MapPin size={12} /> View on Google Maps <ExternalLink size={10} />
          </a>
        </div>
      );
    }


    const rawDisplayVal = val !== undefined && val !== null && val !== '' ? String(val) : '—';
    const displayVal = isUuid(rawDisplayVal)
      ? formatLookupValue(f.name, rawDisplayVal, record, currentUser, organization, company, lookupMap)
      : rawDisplayVal;
    return <span style={{ fontWeight: 600, color: displayVal === '—' ? C.dim : C.text }}>{displayVal}</span>;
  };

  const tabs = ['Details', 'More Details', 'Related'];
  const currentObjKey = String(objectTypeId).toLowerCase();

  /* All fields with Created Date/By, Modified Date/By pushed to VERY END, filtered & ordered by saved Page Layout */
  const rawMergedFields = getAllMergedFields(meta.fields, record, objectTypeId);
  const { detailsFields, additionalFields, allVisibleFields } = getFieldsBySection(objectTypeId, rawMergedFields);
  const mergedFields = allVisibleFields;

  const ghostBtn = {
    display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px',
    borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer',
    color: '#e8ecf7', background: 'rgba(255,255,255,0.07)',
    border: '1px solid rgba(255,255,255,0.14)', backdropFilter: 'blur(8px)', textDecoration: 'none',
  };

  /* Open Step 1 Add Products Modal */
  const handleOpenAddProducts = () => {
    const existingIds = lineItems.map((item) => item.productId);
    setSelectedProdIds(existingIds);
    setProductSearch('');
    setSelectedFamilyFilter('All');
    setIsAddModalOpen(true);
  };

  /* Proceed to Step 2 Edit Selected Products Modal */
  const handleProceedToEditProducts = () => {
    const existingMap = {};
    lineItems.forEach((item) => { existingMap[item.productId] = item; });

    const newEditList = selectedProdIds.map((id) => {
      if (existingMap[id]) return { ...existingMap[id] };
      const prod = catalogProducts.find((p) => p.id === id) || {};
      const price = prod.unit_price || prod.data?.unit_price || 0;
      return {
        productId: prod.id,
        name: prod.name,
        code: prod.code || prod.data?.code || '',
        quantity: 1,
        salesPrice: price,
        discount: 0,
        total: price,
        date: '',
        description: prod.description || prod.data?.description || '',
      };
    });

    setEditLineItems(newEditList);
    setIsAddModalOpen(false);
    setIsEditModalOpen(true);
  };

  /* Save Line Items from Step 2 Modal */
  const handleSaveLineItems = () => {
    syncLineItemsAndAmount(editLineItems);
    setIsEditModalOpen(false);
  };

  /* Delete line item from Related tab table */
  const handleDeleteLineItem = (productId) => {
    const updated = lineItems.filter((item) => item.productId !== productId);
    syncLineItemsAndAmount(updated);
  };

  /* Calculate Grand Total for Deal Line Items */
  const grandTotalAmount = lineItems.reduce((sum, item) => sum + (Number(item.total) || 0), 0);

  /* Filter products for Step 1 modal search & family tabs */
  const filteredCatalogProducts = catalogProducts.filter((prod) => {
    const family = prod.family || prod.data?.family || '';
    if (selectedFamilyFilter !== 'All' && family.toLowerCase() !== selectedFamilyFilter.toLowerCase()) {
      return false;
    }
    if (!productSearch) return true;
    const q = productSearch.toLowerCase();
    const code = prod.code || prod.data?.code || '';
    const desc = prod.description || prod.data?.description || '';
    return (
      (prod.name || '').toLowerCase().includes(q) ||
      code.toLowerCase().includes(q) ||
      family.toLowerCase().includes(q) ||
      desc.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <div style={pageWrap}>
        <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>

          {/* ── Breadcrumb ── */}
          <nav style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, color: C.dim }}>
            <span style={{ cursor: 'pointer' }} onClick={() => navigate('/workspace')}>Workspace</span>
            <ChevronRight size={15} style={{ opacity: 0.5 }} />
            <span style={{ cursor: 'pointer' }} onClick={handleClose}>{meta.pluralDisplayName}</span>
            <ChevronRight size={15} style={{ opacity: 0.5 }} />
            <span style={{ fontWeight: 700, color: C.text }}>{String(recordTitle)}</span>
          </nav>

          {/* ── Header banner (Exact Setup.js Hero Banner Theme, Height & Animations) ── */}
          <section
            style={{
              borderRadius: 22,
              position: 'relative',
              overflow: 'hidden',
              background: 'linear-gradient(135deg, #0d1117 0%, #0a1628 30%, #0d2137 55%, #0a2020 80%, #0d1117 100%)',
              padding: '38px 40px 34px',
              minHeight: 145,
              boxShadow: '0 20px 60px -16px rgba(0,176,155,0.18), 0 8px 32px -8px rgba(13,17,23,0.4)',
              animation: 'dp-slideUp 0.6s cubic-bezier(0.22,1,0.36,1) both',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <style>{`
            @keyframes dp-slideUp {
              from { opacity: 0; transform: translateY(24px); }
              to { opacity: 1; transform: translateY(0); }
            }
            @keyframes dp-float {
              0%, 100% { transform: translateY(0px) rotate(0deg); }
              33% { transform: translateY(-8px) rotate(1deg); }
              66% { transform: translateY(-4px) rotate(-1deg); }
            }
            @keyframes dp-pulseGlow {
              0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(0,214,153,0.4); }
              50% { opacity: 0.7; box-shadow: 0 0 0 6px rgba(0,214,153,0); }
            }
            @keyframes dp-fadeSlideIn {
              from { opacity: 0; transform: translateX(-12px); }
              to { opacity: 1; transform: translateX(0); }
            }
            @keyframes dp-particleDrift {
              0% { transform: translate(0, 0) scale(1); opacity: 0.6; }
              50% { transform: translate(10px, -20px) scale(1.1); opacity: 0.3; }
              100% { transform: translate(-5px, -35px) scale(0.9); opacity: 0; }
            }
          `}</style>

            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  width: i % 2 === 0 ? 6 : 4,
                  height: i % 2 === 0 ? 6 : 4,
                  borderRadius: '50%',
                  background: ['#00b09b', '#4facfe', '#f5576c', '#f6d365', '#a18cd1', '#00d699'][i],
                  top: `${[15, 65, 30, 80, 20, 70][i]}%`,
                  left: `${[75, 82, 88, 70, 94, 78][i]}%`,
                  animation: `dp-particleDrift ${[3, 4, 3.5, 5, 4.5, 3.8][i]}s ease-in-out infinite ${[0, 0.8, 1.2, 0.4, 1.6, 0.2][i]}s`,
                  pointerEvents: 'none',
                }}
              />
            ))}

            <div style={{ position: 'absolute', top: -80, right: 60, width: 280, height: 280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(0,176,155,0.2), transparent 65%)', animation: 'dp-float 7s ease-in-out infinite', pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', bottom: -60, right: 200, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle, rgba(79,172,254,0.15), transparent 65%)', animation: 'dp-float 9s ease-in-out infinite reverse', pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', top: 20, right: 340, width: 140, height: 140, borderRadius: '50%', background: 'radial-gradient(circle, rgba(245,87,108,0.1), transparent 65%)', animation: 'dp-float 6s ease-in-out infinite 1s', pointerEvents: 'none' }} />

            <div style={{ position: 'absolute', inset: 0, opacity: 0.03, backgroundImage: 'linear-gradient(rgba(255,255,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,1) 1px, transparent 1px)', backgroundSize: '48px 48px', pointerEvents: 'none' }} />

            <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 24, width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 20, minWidth: 0, flex: 1 }}>
                <div style={{ position: 'relative', flexShrink: 0 }}>
                  {avatarFor(String(recordTitle), 72, true)}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 14px', borderRadius: 20, background: 'rgba(0,176,155,0.14)', backdropFilter: 'blur(12px)', border: '1px solid rgba(0,176,155,0.35)', alignSelf: 'flex-start', animation: 'dp-fadeSlideIn 0.5s 0.1s both' }}>
                    <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#00d699', animation: 'dp-pulseGlow 2s ease-in-out infinite' }} />
                    {objectIcon(objectTypeId)}
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#00d699', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                      {String(meta.displayName).toUpperCase()} RECORD
                    </span>
                  </div>
                  <h2 style={{ margin: '2px 0 0', fontSize: '1.65rem', fontWeight: 900, color: '#ffffff', letterSpacing: '-0.025em', lineHeight: 1.15, animation: 'dp-fadeSlideIn 0.5s 0.2s both', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {String(recordTitle)}
                  </h2>

                  {subtitleVal && (
                    <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', fontWeight: 500, animation: 'dp-fadeSlideIn 0.5s 0.3s both' }}>
                      {subtitleVal}
                    </p>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', animation: 'dp-fadeSlideIn 0.5s 0.4s both', justifyContent: 'flex-end' }}>
                {deriveHeaderTiles(objectTypeId, record, currentUser, organization, company, lookupMap).map((tile, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '14px 18px',
                      borderRadius: 15,
                      background: 'rgba(255,255,255,0.05)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      textAlign: 'center',
                      minWidth: 84,
                    }}
                  >
                    <div style={{ fontSize: '1.05rem', fontWeight: 900, color: tile.color, lineHeight: 1, marginBottom: 4 }}>
                      {tile.value}
                    </div>
                    <div style={{ fontSize: '0.62rem', fontWeight: 700, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      {tile.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {String(objectTypeId || '').toLowerCase().includes('deal') && (
            <StageProgress
              record={record}
              meta={meta}
              objectTypeId={objectTypeId}
              recordId={recordId}
              onRecordUpdated={(updatedRec) => setRecord(updatedRec)}
              onEdit={handleEditClick}
              emailVal={emailVal}
            />
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottom: `1px solid ${C.border}` }}>
            <div style={{ display: 'flex', gap: 8 }}>
              {tabs.map((tab) => {
                const on = activeTab === tab || (activeTab === 'Overview' && tab === 'Details');
                return (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    style={{
                      marginBottom: -1, padding: '10px 22px', fontSize: 14, cursor: 'pointer',
                      border: 'none', borderBottom: `2px solid ${on ? C.indigo : 'transparent'}`,
                      borderRadius: '12px 12px 0 0',
                      background: on ? 'rgba(99,102,241,.08)' : 'transparent',
                      color: on ? C.text : C.dim, fontWeight: on ? 700 : 500,
                      transition: 'all .2s ease',
                    }}
                  >
                    {tab}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {String(objectTypeId || '').toLowerCase().includes('lead') && (
                isAlreadyConverted ? (
                  <span
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      padding: '8px 16px', borderRadius: 12,
                      fontSize: 13, fontWeight: 700, color: '#059669',
                      background: '#ecfdf5', border: '1.5px solid #a7f3d0',
                    }}
                  >
                    <CheckCircle2 size={15} /> Lead Converted
                  </span>
                ) : (
                  <button
                    onClick={handleOpenConvertModal}
                    disabled={converting || !canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal}
                    title={(!canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal) ? "You do not have permissions to convert leads (requires Lead edit, Company create, Contact create, and Deal create permissions)." : "Convert Lead"}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 7,
                      padding: '10px 18px', borderRadius: 12,
                      fontSize: 13, fontWeight: 700, color: '#fff',
                      background: (converting || !canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal) ? '#cbd5e1' : 'linear-gradient(135deg, #f97316, #ef4444)',
                      border: 'none', cursor: (converting || !canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal) ? 'not-allowed' : 'pointer',
                      boxShadow: (converting || !canUpdateLead || !canCreateCompany || !canCreateContact || !canCreateDeal) ? 'none' : '0 8px 20px -10px rgba(249,115,22,0.55)',
                    }}
                  >
                    {converting ? 'Converting…' : 'Convert'}
                  </button>
                )
              )}
              {isAdmin && (
                <button
                  onClick={() => setShowPageLayoutModal(true)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 7,
                    padding: '10px 18px', borderRadius: 12,
                    fontSize: 13, fontWeight: 700, color: '#334155',
                    background: '#ffffff', border: '1.5px solid #cbd5e1',
                    cursor: 'pointer', boxShadow: '0 2px 5px rgba(0,0,0,0.03)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = '#f8fafc'; e.currentTarget.style.borderColor = '#94a3b8'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = '#ffffff'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                  title="Configure Drag and Drop Page Layout"
                >
                  <LayoutTemplate size={15} style={{ color: '#6366f1' }} /> Page Layout
                </button>
              )}
              <button
                onClick={handleEditClick}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                  padding: '10px 18px', borderRadius: 12,
                  fontSize: 13, fontWeight: 700, color: '#fff',
                  background: 'linear-gradient(135deg, #00b09b, #4facfe)',
                  border: 'none', cursor: 'pointer', boxShadow: '0 8px 20px -10px rgba(0,176,155,0.55)',
                }}
              >
                <Edit3 size={15} /> Edit
              </button>
              <button
                onClick={() => {
                  if (!canDeleteRecord) {
                    showToast("You don't have permission to delete this record.", 'error');
                    return;
                  }
                  setShowDeleteModal(true);
                  setDeleteRecordError(null);
                }}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                  padding: '10px 18px', borderRadius: 12,
                  fontSize: 13, fontWeight: 700, color: '#ffffff',
                  background: canDeleteRecord ? 'linear-gradient(135deg, #f43f5e, #e11d48)' : '#94a3b8',
                  border: 'none', cursor: 'pointer',
                  boxShadow: canDeleteRecord ? '0 8px 20px -10px rgba(244,63,94,0.55)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                <Trash2 size={15} /> Delete
              </button>
              <button
                onClick={handleClose}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                  padding: '10px 18px', borderRadius: 12,
                  fontSize: 13, fontWeight: 700, color: '#475569',
                  background: '#ffffff', border: '1.5px solid #e2e8f0',
                  cursor: 'pointer', transition: 'all 0.15s ease',
                }}
              >
                <ArrowLeft size={15} /> Back
              </button>
            </div>
          </div>

          {(activeTab === 'Details' || activeTab === 'Overview') && (
            <section
              style={{
                borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                boxShadow: '0 18px 40px -30px rgba(20,26,50,.25)', overflow: 'hidden',
              }}
            >
              <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                  <FileText size={16} />
                </span>
                <h3 style={{ margin: 0, fontSize: 13, fontWeight: 800, letterSpacing: '.1em', color: C.text }}>
                  PRIMARY DETAILS
                </h3>
                <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: C.dim, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>{detailsFields.length} fields</span>
                  {isAdmin && (
                    <button
                      onClick={() => setShowPageLayoutModal(true)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        padding: '3px 9px', borderRadius: 7,
                        fontSize: 11, fontWeight: 700, color: '#4f46e5',
                        background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.22)',
                        cursor: 'pointer', transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(99,102,241,0.18)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(99,102,241,0.1)'; }}
                      title="Customize field layout and visibility"
                    >
                      <LayoutTemplate size={11} /> Page Layout
                    </button>
                  )}
                </span>
              </header>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                  gap: '20px 32px',
                  padding: '24px 28px',
                }}
              >
                {detailsFields.map((f) => {
                  const isSystemField = (f.name || '').toLowerCase().includes('created') || (f.name || '').toLowerCase().includes('updated') || (f.name || '').toLowerCase().includes('modified');
                  const renderedVal = renderFieldValue(f);
                  const strVal = typeof renderedVal === 'string' || typeof renderedVal === 'number' ? String(renderedVal) : '';
                  const isLongVal = strVal.length > 40 || strVal.includes('\n');
                  return (
                    <div
                      key={f.name}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        paddingBottom: '14px',
                        background: isSystemField ? 'rgba(248,250,252,0.6)' : 'transparent',
                        padding: isSystemField ? '10px 12px 14px 12px' : '0 0 14px 0',
                        borderRadius: isSystemField ? 10 : 0,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        {fieldIcon(f.name, f.type)}
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', color: isSystemField ? '#475569' : '#64748b' }}>
                          {String(f.label || f.name).toUpperCase()}
                        </span>
                      </div>
                      <div style={{ fontSize: isLongVal ? '0.8rem' : '0.94rem', fontWeight: isLongVal ? 500 : 600, color: '#0f172a', lineHeight: isLongVal ? 1.4 : 1.5, wordBreak: 'break-word' }}>
                        {renderedVal}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {activeTab === 'More Details' && (
            <section
              style={{
                borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                boxShadow: '0 18px 40px -30px rgba(20,26,50,.25)', overflow: 'hidden',
              }}
            >
              <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(16,185,129,.06),rgba(59,130,246,.03))' }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 10, background: 'rgba(16,185,129,.12)', color: '#10b981' }}>
                  <FolderPlus size={16} />
                </span>
                <h3 style={{ margin: 0, fontSize: 13, fontWeight: 800, letterSpacing: '.1em', color: C.text }}>
                  MORE DETAILS & SYSTEM INFO
                </h3>
                <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: C.dim, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>{additionalFields.length} fields</span>
                  {isAdmin && (
                    <button
                      onClick={() => setShowPageLayoutModal(true)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        padding: '3px 9px', borderRadius: 7,
                        fontSize: 11, fontWeight: 700, color: '#059669',
                        background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.22)',
                        cursor: 'pointer', transition: 'all 0.15s ease',
                      }}
                      title="Customize field layout and visibility"
                    >
                      <LayoutTemplate size={11} /> Page Layout
                    </button>
                  )}
                </span>
              </header>

              {additionalFields.length === 0 ? (
                <div style={{ padding: '40px 24px', textAlign: 'center', color: '#64748b' }}>
                  <p style={{ margin: 0, fontSize: '0.92rem', fontWeight: 600 }}>No fields currently assigned to the More Details tab.</p>
                  {isAdmin && (
                    <>
                      <p style={{ margin: '4px 0 16px 0', fontSize: '0.82rem', color: '#94a3b8' }}>Use the Page Layout button to send fields to this tab.</p>
                      <button
                        onClick={() => setShowPageLayoutModal(true)}
                        style={{
                          padding: '8px 16px', borderRadius: 10, fontSize: '0.82rem', fontWeight: 700,
                          color: '#ffffff', background: '#6366f1', border: 'none', cursor: 'pointer',
                        }}
                      >
                        Configure Page Layout
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                    gap: '20px 32px',
                    padding: '24px 28px',
                  }}
                >
                  {additionalFields.map((f) => {
                    const isSystemField = (f.name || '').toLowerCase().includes('created') || (f.name || '').toLowerCase().includes('updated') || (f.name || '').toLowerCase().includes('modified');
                    const renderedVal = renderFieldValue(f);
                    const strVal = typeof renderedVal === 'string' || typeof renderedVal === 'number' ? String(renderedVal) : '';
                    const isLongVal = strVal.length > 40 || strVal.includes('\n');
                    return (
                      <div
                        key={f.name}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          paddingBottom: '14px',
                          background: isSystemField ? 'rgba(248,250,252,0.6)' : 'transparent',
                          padding: isSystemField ? '10px 12px 14px 12px' : '0 0 14px 0',
                          borderRadius: isSystemField ? 10 : 0,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                          {fieldIcon(f.name, f.type)}
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', color: isSystemField ? '#475569' : '#64748b' }}>
                            {String(f.label || f.name).toUpperCase()}
                          </span>
                        </div>
                        <div style={{ fontSize: isLongVal ? '0.8rem' : '0.94rem', fontWeight: isLongVal ? 500 : 600, color: '#0f172a', lineHeight: isLongVal ? 1.4 : 1.5, wordBreak: 'break-word' }}>
                          {renderedVal}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {activeTab === 'Related' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

              {currentObjKey.includes('deal') && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <Package size={20} />
                      </span>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: 6 }}>
                          Products / Line Items <span style={{ fontSize: 13, fontWeight: 600, color: C.dim }}>({lineItems.length} items)</span>
                        </h3>
                      </div>
                    </div>

                    {canUpdateRecord && (
                      <button
                        onClick={handleOpenAddProducts}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px',
                          borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13.5, fontWeight: 700,
                          color: '#fff', background: '#2563eb', boxShadow: '0 8px 18px -8px rgba(37,99,235,.6)',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        + Add Products
                      </button>
                    )}
                  </header>

                  {lineItems.length > 0 ? (
                    <>
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                          <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                              <th style={{ padding: '14px 20px' }}>Product</th>
                              <th style={{ padding: '14px 16px' }}>Qty</th>
                              <th style={{ padding: '14px 16px' }}>Unit Price</th>
                              <th style={{ padding: '14px 16px' }}>Discount</th>
                              <th style={{ padding: '14px 16px' }}>Total</th>
                              <th style={{ padding: '14px 20px', textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lineItems.map((item) => (
                              <tr key={item.productId} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '14px 20px' }}>
                                  <div style={{ fontWeight: 700, color: C.text }}>{item.name}</div>
                                  <div style={{ fontSize: 11, color: C.dim }}>Code: {item.code || '—'}</div>
                                </td>
                                <td style={{ padding: '14px 16px', color: C.text, fontWeight: 700 }}>
                                  {item.quantity}
                                </td>
                                <td style={{ padding: '14px 16px', fontWeight: 600, color: C.text }}>
                                  ${Number(item.salesPrice).toLocaleString()}
                                </td>
                                <td style={{ padding: '14px 16px', color: C.dim }}>
                                  {item.discount ? `$${item.discount}` : '-'}
                                </td>
                                <td style={{ padding: '14px 16px', fontWeight: 800, color: C.text }}>
                                  ${Number(item.total).toLocaleString()}
                                </td>
                                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                  {canUpdateRecord && (
                                    <button
                                      onClick={() => handleDeleteLineItem(item.productId)}
                                      title="Delete Line Item"
                                      style={{
                                        border: 'none', background: '#fef2f2', color: '#ef4444',
                                        borderRadius: '50%', width: 32, height: 32, display: 'inline-flex',
                                        alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                        transition: 'all .15s ease',
                                      }}
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'baseline', gap: 14, padding: '20px 24px', background: '#fafafc', borderTop: `1px solid ${C.border}` }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                          Grand Total
                        </span>
                        <span style={{ fontSize: 26, fontWeight: 900, color: C.text, letterSpacing: '-0.02em' }}>
                          ${grandTotalAmount.toLocaleString()}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div style={{ padding: '40px 24px', textAlign: 'center', color: C.dim, fontSize: 14 }}>
                      No products added to this deal yet. Click <strong>"+ Add Products"</strong> to add line items.
                    </div>
                  )}
                </section>
              )}

              {(currentObjKey.includes('company') || currentObjKey.includes('account')) && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <Briefcase size={18} />
                      </span>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                          DEALS
                        </h3>
                        <span style={{ fontSize: 12, color: C.dim }}>Deals linked to {recordTitle}</span>
                      </div>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        {relatedDeals.length}
                      </span>
                    </div>

                    <button
                      onClick={() => navigate(`/workspace/object/deal/new?company_id=${recordId}`)}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                        borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                        color: '#fff', background: C.primaryGrad, boxShadow: '0 8px 18px -8px rgba(99,102,241,.6)',
                      }}
                    >
                      <Plus size={15} /> New Deal
                    </button>
                  </header>

                  {relatedDeals.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                            <th style={{ padding: '12px 20px' }}>Deal Name</th>
                            <th style={{ padding: '12px 16px' }}>Stage</th>
                            <th style={{ padding: '12px 16px' }}>Amount</th>
                            <th style={{ padding: '12px 16px' }}>Primary Contact</th>
                            <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedDeals.map((deal) => (
                            <tr key={deal.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                              <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                <Link to={`/workspace/object/deal/${deal.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <Briefcase size={14} />
                                  {deal.name || deal.title || 'Untitled Deal'}
                                </Link>
                              </td>
                              <td style={{ padding: '14px 16px' }}>{statusBadge(deal.stage || deal.status)}</td>
                              <td style={{ padding: '14px 16px', fontWeight: 700, color: C.text }}>
                                {deal.amount ? `$${Number(deal.amount).toLocaleString()}` : '—'}
                              </td>
                              <td style={{ padding: '14px 16px', color: C.dim }}>
                                {deal.contact_id && lookupMap.contacts[deal.contact_id] ? (
                                  <Link to={`/workspace/object/contact/${deal.contact_id}`} style={{ color: C.text, textDecoration: 'none', fontWeight: 600 }}>
                                    {lookupMap.contacts[deal.contact_id].name}
                                  </Link>
                                ) : '—'}
                              </td>
                              <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                <Link to={`/workspace/object/deal/${deal.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                  View <ChevronRight size={14} />
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No deals created for this company yet. Click <strong>"+ New Deal"</strong> above to add one.
                    </div>
                  )}
                </section>
              )}

              {(currentObjKey.includes('company') || currentObjKey.includes('account') || currentObjKey.includes('deal') || (!currentObjKey.includes('contact') && !currentObjKey.includes('segment') && relatedContacts.length > 0)) && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(34,211,238,.14)', color: C.cyan }}>
                        <Users size={18} />
                      </span>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                          CONTACTS
                        </h3>
                        <span style={{ fontSize: 12, color: C.dim }}>People associated with {recordTitle}</span>
                      </div>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(34,211,238,.14)', color: '#0891b2' }}>
                        {relatedContacts.length}
                      </span>
                    </div>

                    <button
                      onClick={() => {
                        const targetQuery = currentObjKey.includes('company')
                          ? `company_id=${recordId}`
                          : (currentObjKey.includes('deal')
                            ? `deal_id=${recordId}${record.company_id ? `&company_id=${record.company_id}` : ''}`
                            : '');
                        navigate(`/workspace/object/contact/new${targetQuery ? `?${targetQuery}` : ''}`);
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                        borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                        color: '#fff', background: C.primaryGrad, boxShadow: '0 8px 18px -8px rgba(34,211,238,.6)',
                      }}
                    >
                      <Plus size={15} /> New Contact
                    </button>
                  </header>

                  {relatedContacts.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                            <th style={{ padding: '12px 20px' }}>Contact Name</th>
                            <th style={{ padding: '12px 16px' }}>Association</th>
                            <th style={{ padding: '12px 16px' }}>Email</th>
                            <th style={{ padding: '12px 16px' }}>Phone</th>
                            <th style={{ padding: '12px 16px' }}>Title</th>
                            <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedContacts.map((ct) => {
                            const isPrimary = String(ct.id) === String(record?.secondary_parent_id || record?.contact_id || primaryContact?.id);
                            return (
                              <tr key={ct.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                  <Link to={`/workspace/object/contact/${ct.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    {smallAvatar(ct.name || ct.first_name, 24)}
                                    {ct.name || `${ct.first_name || ''} ${ct.last_name || ''}`.trim() || 'Untitled Contact'}
                                  </Link>
                                </td>
                                <td style={{ padding: '14px 16px' }}>
                                  {isPrimary ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 6, background: '#ede9fe', color: '#6d28d9', fontSize: 11, fontWeight: 700 }}>
                                      Primary
                                    </span>
                                  ) : (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 6, background: '#f1f5f9', color: C.dim, fontSize: 11, fontWeight: 700 }}>
                                      Associated
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding: '14px 16px', color: C.dim }}>
                                  {ct.email ? <a href={`mailto:${ct.email}`} style={{ color: C.indigo, textDecoration: 'none' }}>{ct.email}</a> : '—'}
                                </td>
                                <td style={{ padding: '14px 16px', color: C.text }}>{ct.phone || '—'}</td>
                                <td style={{ padding: '14px 16px', color: C.dim }}>{ct.title || '—'}</td>
                                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                  <Link to={`/workspace/object/contact/${ct.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                    View <ChevronRight size={14} />
                                  </Link>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No contacts associated with this record yet. Click <strong>"+ New Contact"</strong> above to add one.
                    </div>
                  )}
                </section>
              )}

              {(currentObjKey.includes('contact') || currentObjKey.includes('deal') || (!currentObjKey.includes('company') && !currentObjKey.includes('segment') && relatedCompanies.length > 0)) && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <Building2 size={18} />
                      </span>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                          LINKED COMPANIES
                        </h3>
                        <span style={{ fontSize: 12, color: C.dim }}>Companies associated with {recordTitle}</span>
                      </div>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        {relatedCompanies.length}
                      </span>
                    </div>

                    <button
                      onClick={() => {
                        const targetQuery = currentObjKey.includes('contact')
                          ? `contact_id=${recordId}`
                          : (currentObjKey.includes('deal') ? `deal_id=${recordId}` : '');
                        navigate(`/workspace/object/company/new${targetQuery ? `?${targetQuery}` : ''}`);
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                        borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                        color: '#fff', background: C.primaryGrad,
                      }}
                    >
                      <Plus size={15} /> New Company
                    </button>
                  </header>

                  {relatedCompanies.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                            <th style={{ padding: '12px 20px' }}>Company Name</th>
                            <th style={{ padding: '12px 16px' }}>Association</th>
                            <th style={{ padding: '12px 16px' }}>Domain / Website</th>
                            <th style={{ padding: '12px 16px' }}>Phone / Location</th>
                            <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedCompanies.map((comp) => {
                            const isPrimary = String(comp.id) === String(record?.parent_id || record?.company_id || parentCompany?.id);
                            return (
                              <tr key={comp.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                  <Link to={`/workspace/object/company/${comp.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    {smallAvatar(comp.name, 24)}
                                    {comp.name || comp.company_name || 'Untitled Company'}
                                  </Link>
                                </td>
                                <td style={{ padding: '14px 16px' }}>
                                  {isPrimary ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 6, background: '#ede9fe', color: '#6d28d9', fontSize: 11, fontWeight: 700 }}>
                                      Primary
                                    </span>
                                  ) : (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 6, background: '#f1f5f9', color: C.dim, fontSize: 11, fontWeight: 700 }}>
                                      Associated
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding: '14px 16px' }}>
                                  {renderUrlLink(comp.domain || comp.data?.domain || comp.data?.website || comp.website)}
                                </td>
                                <td style={{ padding: '14px 16px', color: C.text }}>
                                  {comp.phone || comp.data?.phone || comp.city || comp.data?.city || '—'}
                                </td>
                                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                  <Link to={`/workspace/object/company/${comp.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                    View <ChevronRight size={14} />
                                  </Link>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No companies associated with this record yet. Click <strong>"+ New Company"</strong> above to add one.
                    </div>
                  )}
                </section>
              )}

              {currentObjKey.includes('contact') && (
                <>

                  <section style={{
                    borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                    boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                  }}>
                    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                          <Briefcase size={18} />
                        </span>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                          DEALS
                        </h3>
                        <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                          {relatedDeals.length}
                        </span>
                      </div>

                      <button
                        onClick={() => navigate(`/workspace/object/deal/new?contact_id=${recordId}${record.company_id ? `&company_id=${record.company_id}` : ''}`)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                          borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                          color: '#fff', background: C.primaryGrad,
                        }}
                      >
                        <Plus size={15} /> New Deal
                      </button>
                    </header>

                    {relatedDeals.length > 0 ? (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                          <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                              <th style={{ padding: '12px 20px' }}>Deal Name</th>
                              <th style={{ padding: '12px 16px' }}>Stage</th>
                              <th style={{ padding: '12px 16px' }}>Amount</th>
                              <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {relatedDeals.map((deal) => (
                              <tr key={deal.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                  <Link to={`/workspace/object/deal/${deal.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <Briefcase size={14} />
                                    {deal.name || deal.title || 'Untitled Deal'}
                                  </Link>
                                </td>
                                <td style={{ padding: '14px 16px' }}>{statusBadge(deal.stage || deal.status)}</td>
                                <td style={{ padding: '14px 16px', fontWeight: 700, color: C.text }}>
                                  {deal.amount ? `$${Number(deal.amount).toLocaleString()}` : '—'}
                                </td>
                                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                  <Link to={`/workspace/object/deal/${deal.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                    View <ChevronRight size={14} />
                                  </Link>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                        No deals associated with this contact yet.
                      </div>
                    )}
                  </section>

                  {/* SEGMENTS ASSOCIATED WITH CONTACT */}
                  <section style={{
                    borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                    boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                  }}>
                    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                          <Layers size={18} />
                        </span>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                          SEGMENTS
                        </h3>
                        <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                          {associatedSegments.length}
                        </span>
                      </div>
                    </header>

                    {associatedSegments.length > 0 ? (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                          <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                              <th style={{ padding: '12px 20px' }}>Segment Name</th>
                              <th style={{ padding: '12px 16px' }}>Type</th>
                              <th style={{ padding: '12px 16px' }}>Status</th>
                              <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {associatedSegments.map((seg) => (
                              <tr key={seg.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                                <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                  <Link to={`/workspace/object/segment/${seg.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <Layers size={14} />
                                    {seg.name || seg.data?.name || 'Untitled Segment'}
                                  </Link>
                                </td>
                                <td style={{ padding: '14px 16px' }}>
                                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, background: '#f1f5f9', color: '#475569' }}>
                                    {seg.type || seg.data?.type || seg.data?.hubspot_processing_type || 'Static'}
                                  </span>
                                </td>
                                <td style={{ padding: '14px 16px' }}>
                                  {statusBadge(seg.status || seg.data?.status || 'Active')}
                                </td>
                                <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                  <Link to={`/workspace/object/segment/${seg.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                    View <ChevronRight size={14} />
                                  </Link>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                        No segments associated with this contact yet.
                      </div>
                    )}
                  </section>
                </>
              )}

              {currentObjKey.includes('campaign') && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <LayoutTemplate size={18} />
                      </span>
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                        FORMS
                      </h3>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        {relatedForms.length}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        onClick={() => setShowLinkFormModal(true)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                          borderRadius: 10, border: `1px solid ${C.indigo}`, cursor: 'pointer', fontSize: 13, fontWeight: 700,
                          color: C.indigo, background: 'rgba(99,102,241,.06)',
                        }}
                      >
                        <Plus size={15} /> Link Existing
                      </button>
                      <button
                        onClick={() => navigate(`/workspace/forms/new?campaign_id=${recordId}`)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                          borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                          color: '#fff', background: C.primaryGrad,
                        }}
                      >
                        <Plus size={15} /> New Form
                      </button>
                    </div>
                  </header>

                  {relatedForms.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                            <th style={{ padding: '12px 20px' }}>Form Name</th>
                            <th style={{ padding: '12px 16px' }}>Status</th>
                            <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedForms.map((f) => (
                            <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                              <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                <Link to={`/workspace/object/form/${f.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <LayoutTemplate size={14} />
                                  {f.name || 'Untitled Form'}
                                </Link>
                              </td>
                              <td style={{ padding: '14px 16px' }}>{statusBadge(f.status || 'Active')}</td>
                              <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                <Link to={`/workspace/object/form/${f.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                  View <ChevronRight size={14} />
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No forms associated with this campaign yet.
                    </div>
                  )}
                </section>
              )}

              {currentObjKey.includes('form') && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <Briefcase size={18} />
                      </span>
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                        CONVERTED DEALS
                      </h3>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        {relatedDeals.length}
                      </span>
                    </div>
                  </header>

                  {relatedDeals.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                            <th style={{ padding: '12px 20px' }}>Deal Name</th>
                            <th style={{ padding: '12px 16px' }}>Stage</th>
                            <th style={{ padding: '12px 16px' }}>Amount</th>
                            <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {relatedDeals.map((deal) => (
                            <tr key={deal.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                              <td style={{ padding: '14px 20px', fontWeight: 700 }}>
                                <Link to={`/workspace/object/deal/${deal.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <Briefcase size={14} />
                                  {deal.name || deal.title || 'Untitled Deal'}
                                </Link>
                              </td>
                              <td style={{ padding: '14px 16px' }}>{statusBadge(deal.stage || deal.status)}</td>
                              <td style={{ padding: '14px 16px', fontWeight: 700, color: C.text }}>
                                {deal.amount ? `$${Number(deal.amount).toLocaleString()}` : '—'}
                              </td>
                              <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                <Link to={`/workspace/object/deal/${deal.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                  View <ChevronRight size={14} />
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No deals created from leads submitted via this form yet.
                    </div>
                  )}
                </section>
              )}



              {currentObjKey.includes('segment') && (
                <section style={{
                  borderRadius: 22, border: `1px solid ${C.border}`, background: C.card,
                  boxShadow: '0 18px 40px -30px rgba(20,26,50,.35)', overflow: 'hidden',
                }}>
                  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg,rgba(99,102,241,.06),rgba(34,211,238,.03))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 10, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        <Users size={18} />
                      </span>
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, letterSpacing: '.05em', color: C.text }}>
                        RELATED CONTACTS
                      </h3>
                      <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800, background: 'rgba(99,102,241,.12)', color: C.indigo }}>
                        {segmentContacts.length.toLocaleString()}
                      </span>
                      {selectedSegmentContactIds.length > 0 && (
                        <span style={{
                          padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 800,
                          background: '#ffe4e6', color: '#e11d48', border: '1px solid #fecdd3',
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          animation: 'fadeIn 0.2s ease',
                        }}>
                          {selectedSegmentContactIds.length} selected
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {segmentContacts.length > 5 && (
                        <div style={{ position: 'relative', width: 220 }}>
                          <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', pointerEvents: 'none' }} />
                          <input
                            type="text"
                            value={segmentContactsSearch}
                            onChange={(e) => {
                              setSegmentContactsSearch(e.target.value);
                              setSegmentContactsPage(1);
                            }}
                            placeholder={`Search ${segmentContacts.length.toLocaleString()} contacts...`}
                            style={{
                              width: '100%', padding: '6px 28px 6px 30px', borderRadius: 9,
                              fontSize: 12.5, border: '1px solid #cbd5e1', outline: 'none',
                              background: '#fff', color: '#1e293b', boxSizing: 'border-box',
                            }}
                          />
                          {segmentContactsSearch && (
                            <button
                              type="button"
                              onClick={() => { setSegmentContactsSearch(''); setSegmentContactsPage(1); }}
                              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', padding: 0 }}
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      )}
                      {selectedSegmentContactIds.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => setSelectedSegmentContactIds([])}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px',
                              borderRadius: 10, border: `1px solid ${C.border}`, cursor: 'pointer', fontSize: 13, fontWeight: 600,
                              color: C.dim, background: '#fff', transition: 'all 0.15s ease',
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = '#fff'; }}
                          >
                            Deselect All
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenBulkRemoveSegmentContactsModal}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                              borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                              color: '#fff', background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                              boxShadow: '0 4px 14px -2px rgba(225, 29, 72, 0.45)', transition: 'all 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.filter = 'brightness(1.08)';
                              e.currentTarget.style.transform = 'translateY(-1px)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.filter = 'none';
                              e.currentTarget.style.transform = 'none';
                            }}
                          >
                            <Trash2 size={15} /> Remove Selected ({selectedSegmentContactIds.length})
                          </button>
                        </>
                      )}
                      <button
                        onClick={handleExportSegmentContacts}
                        title="Export contacts to CSV"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                          borderRadius: 10, border: `1px solid ${C.border}`, cursor: 'pointer', fontSize: 13, fontWeight: 700,
                          color: C.text, background: '#fff', transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = '#fff'; }}
                      >
                        <Download size={15} /> Export Contacts
                      </button>
                      <button
                        onClick={handleOpenAddSegmentContactsModal}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px',
                          borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
                          color: '#fff', background: C.primaryGrad,
                        }}
                      >
                        <Plus size={15} /> Add Contacts
                      </button>
                    </div>
                  </header>

                  {filteredSegmentContacts.length > 0 ? (
                    <>
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                          <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${C.border}`, color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                              <th style={{ width: 44, padding: '12px 14px 12px 20px', textAlign: 'center' }}>
                                <input
                                  type="checkbox"
                                  checked={filteredSegmentContacts.length > 0 && selectedSegmentContactIds.length === filteredSegmentContacts.length}
                                  ref={(el) => {
                                    if (el) {
                                      el.indeterminate = selectedSegmentContactIds.length > 0 && selectedSegmentContactIds.length < filteredSegmentContacts.length;
                                    }
                                  }}
                                  onChange={handleToggleSelectAllSegmentContacts}
                                  aria-label="Select all contacts"
                                  style={{ width: 16, height: 16, cursor: 'pointer', accentColor: '#4f46e5', verticalAlign: 'middle' }}
                                />
                              </th>
                              <th style={{ padding: '12px 16px' }}>Contact Name</th>
                              <th style={{ padding: '12px 16px' }}>Email</th>
                              <th style={{ padding: '12px 16px' }}>Phone</th>
                              <th style={{ padding: '12px 16px' }}>Company</th>
                              <th style={{ padding: '12px 20px', textAlign: 'right' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginatedSegmentContacts.map((ct) => {
                              const isSelected = selectedSegmentContactIds.includes(String(ct.id));
                              return (
                                <tr
                                  key={ct.id}
                                  style={{
                                    borderBottom: `1px solid ${C.border}`,
                                    backgroundColor: isSelected ? 'rgba(99, 102, 241, 0.05)' : 'transparent',
                                    transition: 'background-color 0.15s ease',
                                  }}
                                >
                                  <td style={{ width: 44, padding: '14px 14px 14px 20px', textAlign: 'center' }}>
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => handleToggleSelectSegmentContact(ct.id)}
                                      aria-label={`Select contact ${ct.name || 'contact'}`}
                                      style={{ width: 16, height: 16, cursor: 'pointer', accentColor: '#4f46e5', verticalAlign: 'middle' }}
                                    />
                                  </td>
                                  <td style={{ padding: '14px 16px', fontWeight: 700 }}>
                                    <Link to={`/workspace/object/contact/${ct.id}`} style={{ color: C.indigo, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                      <User size={14} />
                                      {ct.name || `${ct.first_name || ''} ${ct.last_name || ''}`.trim() || 'Unnamed Contact'}
                                    </Link>
                                  </td>
                                  <td style={{ padding: '14px 16px', color: C.dim }}>
                                    {ct.email || ct.data?.email || '—'}
                                  </td>
                                  <td style={{ padding: '14px 16px', color: C.dim }}>
                                    {ct.phone || ct.data?.phone || ct.mobile || '—'}
                                  </td>
                                  <td style={{ padding: '14px 16px', color: C.text, fontWeight: 600 }}>
                                    {ct.company_name || ct.data?.company_name || '—'}
                                  </td>
                                  <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                      <Link to={`/workspace/object/contact/${ct.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, background: '#f1f5f9', color: C.text, fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>
                                        View <ChevronRight size={14} />
                                      </Link>
                                      <button
                                        onClick={() => handleOpenRemoveSegmentContactModal(ct)}
                                        title="Remove from Segment"
                                        style={{
                                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                          padding: '6px 10px', borderRadius: 8, border: '1px solid #fee2e2',
                                          background: '#fff1f2', color: '#e11d48', cursor: 'pointer',
                                          transition: 'all 0.15s ease',
                                        }}
                                        onMouseEnter={(e) => {
                                          e.currentTarget.style.background = '#ffe4e6';
                                          e.currentTarget.style.borderColor = '#fca5a5';
                                        }}
                                        onMouseLeave={(e) => {
                                          e.currentTarget.style.background = '#fff1f2';
                                          e.currentTarget.style.borderColor = '#fee2e2';
                                        }}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Controls */}
                      {totalSegmentContactPages > 1 && (
                        <div style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
                          padding: '12px 24px', borderTop: `1px solid ${C.border}`, background: '#f8fafc',
                          fontSize: 12.5, color: '#64748b',
                        }}>
                          <div>
                            Showing <b>{((segmentContactsPage - 1) * SEGMENT_CONTACTS_PER_PAGE) + 1}</b>–<b>{Math.min(segmentContactsPage * SEGMENT_CONTACTS_PER_PAGE, filteredSegmentContacts.length)}</b> of <b>{filteredSegmentContacts.length.toLocaleString()}</b> contacts
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => setSegmentContactsPage((p) => Math.max(1, p - 1))}
                              disabled={segmentContactsPage === 1}
                              style={{
                                padding: '5px 12px', borderRadius: 8, border: '1px solid #cbd5e1',
                                background: segmentContactsPage === 1 ? '#f1f5f9' : '#fff',
                                color: segmentContactsPage === 1 ? '#94a3b8' : '#334155',
                                cursor: segmentContactsPage === 1 ? 'not-allowed' : 'pointer',
                                fontWeight: 600, fontSize: 12,
                              }}
                            >
                              Previous
                            </button>
                            <span style={{ fontWeight: 700, color: '#334155' }}>
                              Page {segmentContactsPage} of {totalSegmentContactPages}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSegmentContactsPage((p) => Math.min(totalSegmentContactPages, p + 1))}
                              disabled={segmentContactsPage === totalSegmentContactPages}
                              style={{
                                padding: '5px 12px', borderRadius: 8, border: '1px solid #cbd5e1',
                                background: segmentContactsPage === totalSegmentContactPages ? '#f1f5f9' : '#fff',
                                color: segmentContactsPage === totalSegmentContactPages ? '#94a3b8' : '#334155',
                                cursor: segmentContactsPage === totalSegmentContactPages ? 'not-allowed' : 'pointer',
                                fontWeight: 600, fontSize: 12,
                              }}
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : segmentContacts.length > 0 ? (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No contacts matched your search "{segmentContactsSearch}".
                    </div>
                  ) : (
                    <div style={{ padding: '36px 24px', textAlign: 'center', color: C.dim, fontSize: 13.5 }}>
                      No contacts added to this segment yet. Click "Add Contacts" to associate contacts.
                    </div>
                  )}
                </section>
              )}

              {!currentObjKey.includes('segment') && relatedDeals.length === 0 && relatedContacts.length === 0 && relatedCompanies.length === 0 && relatedForms.length === 0 && lineItems.length === 0 && segmentContacts.length === 0 && (
                <section style={{
                  borderRadius: 22, border: `1px dashed ${C.border}`, background: 'rgba(255,255,255,.6)',
                  padding: '64px 26px', textAlign: 'center', color: C.dim, fontSize: 14,
                }}>
                  No related records configured for {meta.displayName}.
                </section>
              )}

            </div>
          )}
        </div>
      </div>

      {isAddModalOpen && ReactDOM.createPortal(
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
          animation: 'mod-fade-in 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        }}>
          <div style={{
            background: '#ffffff', borderRadius: 24, width: '100%', maxWidth: 920,
            boxShadow: '0 30px 60px -15px rgba(15,23,42,0.3)', border: '1px solid rgba(226,232,240,0.9)',
            overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '90vh',
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '24px 32px 18px', borderBottom: '1px solid #f1f5f9',
              background: 'linear-gradient(180deg,#ffffff 0%,#f8fafc 100%)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{
                  width: 44, height: 44, borderRadius: 14,
                  background: 'linear-gradient(135deg,#3b82f6,#2563eb)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#ffffff', boxShadow: '0 8px 16px -4px rgba(37,99,235,0.4)',
                }}>
                  <Package size={22} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
                      Add Products
                    </h3>
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      padding: '3px 10px', borderRadius: 999, fontSize: 11.5,
                      fontWeight: 700, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe',
                    }}>
                      Price Book: Standard
                    </span>
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b', fontWeight: 500 }}>
                    Select products from your standard catalog to add line items to this deal.
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsAddModalOpen(false)}
                style={{
                  border: 'none', background: '#f1f5f9', cursor: 'pointer', color: '#64748b',
                  width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', transition: 'all 0.15s ease',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px 32px 14px', background: '#fafafc', borderBottom: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ position: 'relative' }}>
                <Search size={18} style={{ position: 'absolute', left: 16, top: 13, color: '#94a3b8' }} />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search products by name, product code, description, or family..."
                  style={{
                    width: '100%', padding: '12px 16px 12px 46px', borderRadius: 14,
                    border: '1.5px solid #cbd5e1', fontSize: 14, fontWeight: 500, outline: 'none',
                    background: '#ffffff', boxShadow: '0 2px 8px rgba(15,23,42,0.04)',
                    transition: 'all 0.2s ease',
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.06em', marginRight: 4 }}>
                  Family:
                </span>
                {['All', 'Software', 'Services', 'Add-ons'].map((family) => {
                  const on = selectedFamilyFilter === family;
                  return (
                    <button
                      key={family}
                      onClick={() => setSelectedFamilyFilter(family)}
                      style={{
                        padding: '6px 14px', borderRadius: 999, fontSize: 12.5, fontWeight: on ? 800 : 600,
                        border: `1px solid ${on ? '#2563eb' : '#e2e8f0'}`,
                        background: on ? '#eff6ff' : '#ffffff', color: on ? '#1d4ed8' : '#475569',
                        cursor: 'pointer', transition: 'all 0.15s ease',
                      }}
                    >
                      {family}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Counter & Table Container */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px 32px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: '#2563eb', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={16} /> Selected ({selectedProdIds.length})
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#64748b' }}>
                  Showing {filteredCatalogProducts.length} of {catalogProducts.length} products
                </span>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#475569', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                    <th style={{ padding: '12px 10px', width: 44 }}>
                      <input
                        type="checkbox"
                        checked={filteredCatalogProducts.length > 0 && filteredCatalogProducts.every((p) => selectedProdIds.includes(p.id))}
                        onChange={(e) => {
                          if (e.target.checked) {
                            const allIds = Array.from(new Set([...selectedProdIds, ...filteredCatalogProducts.map((p) => p.id)]));
                            setSelectedProdIds(allIds);
                          } else {
                            const filteredIds = filteredCatalogProducts.map((p) => p.id);
                            setSelectedProdIds(selectedProdIds.filter((id) => !filteredIds.includes(id)));
                          }
                        }}
                        style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#2563eb' }}
                      />
                    </th>
                    <th style={{ padding: '12px 14px' }}>Product Name</th>
                    <th style={{ padding: '12px 14px' }}>Product Code</th>
                    <th style={{ padding: '12px 14px' }}>List Price</th>
                    <th style={{ padding: '12px 14px' }}>Description</th>
                    <th style={{ padding: '12px 14px' }}>Family</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCatalogProducts.map((prod) => {
                    const isChecked = selectedProdIds.includes(prod.id);
                    return (
                      <tr
                        key={prod.id}
                        onClick={() => {
                          if (isChecked) {
                            setSelectedProdIds(selectedProdIds.filter((id) => id !== prod.id));
                          } else {
                            setSelectedProdIds([...selectedProdIds, prod.id]);
                          }
                        }}
                        style={{
                          borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                          background: isChecked ? 'rgba(37,99,235,0.05)' : 'transparent',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseOver={(e) => { if (!isChecked) e.currentTarget.style.background = '#f8fafc'; }}
                        onMouseOut={(e) => { if (!isChecked) e.currentTarget.style.background = 'transparent'; }}
                      >
                        <td style={{ padding: '14px 10px' }} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedProdIds([...selectedProdIds, prod.id]);
                              } else {
                                setSelectedProdIds(selectedProdIds.filter((id) => id !== prod.id));
                              }
                            }}
                            style={{ width: 18, height: 18, cursor: 'pointer', accentColor: '#2563eb' }}
                          />
                        </td>
                        <td style={{ padding: '14px 14px', fontWeight: 800, color: '#1d4ed8', fontSize: '0.95rem' }}>
                          {prod.name}
                        </td>
                        <td style={{ padding: '14px 14px', color: '#64748b', fontWeight: 600, fontFamily: 'monospace', fontSize: 13 }}>
                          {prod.code || prod.data?.code || 'N/A'}
                        </td>
                        <td style={{ padding: '14px 14px', fontWeight: 800, color: '#0f172a' }}>
                          ${(prod.unit_price || prod.data?.unit_price || 0).toLocaleString()}
                        </td>
                        <td style={{ padding: '14px 14px', color: '#475569' }}>
                          {prod.description || prod.data?.description || '—'}
                        </td>
                        <td style={{ padding: '14px 14px' }}>
                          {familyBadge(prod.family || prod.data?.family)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '20px 32px', borderTop: '1px solid #e2e8f0', background: '#fafafc',
            }}>
              <span style={{ fontSize: 13, color: '#64748b', fontWeight: 600 }}>
                {selectedProdIds.length} product(s) selected
              </span>
              <div style={{ display: 'flex', gap: 12 }}>
                <button
                  onClick={() => setIsAddModalOpen(false)}
                  style={{
                    padding: '10px 24px', borderRadius: 12, border: '1px solid #cbd5e1',
                    background: '#ffffff', fontSize: 14, fontWeight: 700, color: '#334155', cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  disabled={selectedProdIds.length === 0}
                  onClick={handleProceedToEditProducts}
                  style={{
                    padding: '10px 28px', borderRadius: 12, border: 'none',
                    background: selectedProdIds.length === 0 ? '#93c5fd' : 'linear-gradient(135deg,#2563eb,#3b82f6)',
                    fontSize: 14, fontWeight: 700, color: '#ffffff',
                    cursor: selectedProdIds.length === 0 ? 'not-allowed' : 'pointer',
                    boxShadow: selectedProdIds.length === 0 ? 'none' : '0 10px 22px -6px rgba(37,99,235,0.5)',
                  }}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ═══════════════════════════════════════════════════════════════
         STEP 2 MODAL: EDIT SELECTED PRODUCTS (Enhanced Premium UI)
         ═══════════════════════════════════════════════════════════════ */}
      {isEditModalOpen && ReactDOM.createPortal(
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
          animation: 'mod-fade-in 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        }}>
          <div style={{
            background: '#ffffff', borderRadius: 24, width: '100%', maxWidth: 980,
            boxShadow: '0 30px 60px -15px rgba(15,23,42,0.3)', border: '1px solid rgba(226,232,240,0.9)',
            overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '90vh',
          }}>
            {/* Modal Header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '24px 32px 18px', borderBottom: '1px solid #f1f5f9',
              background: 'linear-gradient(180deg,#ffffff 0%,#f8fafc 100%)',
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
                  Edit Selected Products
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#64748b', fontWeight: 500 }}>
                  Adjust quantities, sales prices, line descriptions, and dates before saving.
                </p>
              </div>

              <button
                onClick={() => setIsEditModalOpen(false)}
                style={{
                  border: 'none', background: '#f1f5f9', cursor: 'pointer', color: '#64748b',
                  width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', transition: 'all 0.15s ease',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Editable Table */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 32px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13.5 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#475569', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                    <th style={{ padding: '12px 8px', width: 30 }}>#</th>
                    <th style={{ padding: '12px 12px' }}>*Product</th>
                    <th style={{ padding: '12px 12px', width: 130 }}>*Quantity</th>
                    <th style={{ padding: '12px 12px', width: 160 }}>*Sales Price</th>
                    <th style={{ padding: '12px 12px', width: 160 }}>Date</th>
                    <th style={{ padding: '12px 12px' }}>Line Description</th>
                    <th style={{ padding: '12px 8px', width: 44, textAlign: 'center' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {editLineItems.map((item, idx) => (
                    <tr key={item.productId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '14px 8px', color: '#64748b', fontWeight: 700 }}>{idx + 1}</td>
                      <td style={{ padding: '14px 12px', fontWeight: 800, color: '#1d4ed8' }}>{item.name}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => {
                            const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                            const updated = editLineItems.map((it) =>
                              it.productId === item.productId
                                ? { ...it, quantity: q, total: q * Number(it.salesPrice) }
                                : it
                            );
                            setEditLineItems(updated);
                          }}
                          style={{
                            width: '100%', padding: '9px 12px', borderRadius: 10,
                            border: '1px solid #cbd5e1', fontSize: 14, outline: 'none', fontWeight: 700,
                          }}
                        />
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <input
                          type="number"
                          value={item.salesPrice}
                          onChange={(e) => {
                            const sp = parseFloat(e.target.value) || 0;
                            const updated = editLineItems.map((it) =>
                              it.productId === item.productId
                                ? { ...it, salesPrice: sp, total: Number(it.quantity) * sp }
                                : it
                            );
                            setEditLineItems(updated);
                          }}
                          style={{
                            width: '100%', padding: '9px 12px', borderRadius: 10,
                            border: '1px solid #cbd5e1', fontSize: 14, outline: 'none', fontWeight: 700,
                          }}
                        />
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <input
                          type="date"
                          value={item.date || ''}
                          onChange={(e) => {
                            const d = e.target.value;
                            const updated = editLineItems.map((it) =>
                              it.productId === item.productId ? { ...it, date: d } : it
                            );
                            setEditLineItems(updated);
                          }}
                          style={{
                            width: '100%', padding: '9px 12px', borderRadius: 10,
                            border: '1px solid #cbd5e1', fontSize: 13, outline: 'none',
                          }}
                        />
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <input
                          type="text"
                          value={item.description || ''}
                          onChange={(e) => {
                            const desc = e.target.value;
                            const updated = editLineItems.map((it) =>
                              it.productId === item.productId ? { ...it, description: desc } : it
                            );
                            setEditLineItems(updated);
                          }}
                          style={{
                            width: '100%', padding: '9px 12px', borderRadius: 10,
                            border: '1px solid #cbd5e1', fontSize: 13, outline: 'none',
                          }}
                        />
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                        <button
                          onClick={() => {
                            setEditLineItems(editLineItems.filter((it) => it.productId !== item.productId));
                          }}
                          title="Remove item"
                          style={{
                            border: 'none', background: '#fef2f2', color: '#ef4444',
                            borderRadius: '50%', width: 34, height: 34, display: 'inline-flex',
                            alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '20px 32px', borderTop: '1px solid #e2e8f0', background: '#fafafc',
            }}>
              <button
                onClick={() => {
                  setIsEditModalOpen(false);
                  setIsAddModalOpen(true);
                }}
                style={{
                  padding: '10px 24px', borderRadius: 12, border: '1px solid #cbd5e1',
                  background: '#ffffff', fontSize: 14, fontWeight: 700, color: '#334155', cursor: 'pointer',
                }}
              >
                Back
              </button>
              <div style={{ display: 'flex', gap: 12 }}>
                <button
                  onClick={() => setIsEditModalOpen(false)}
                  style={{
                    padding: '10px 24px', borderRadius: 12, border: '1px solid #cbd5e1',
                    background: '#ffffff', fontSize: 14, fontWeight: 700, color: '#334155', cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveLineItems}
                  style={{
                    padding: '10px 28px', borderRadius: 12, border: 'none',
                    background: 'linear-gradient(135deg,#2563eb,#3b82f6)', fontSize: 14,
                    fontWeight: 700, color: '#ffffff', cursor: 'pointer',
                    boxShadow: '0 10px 22px -6px rgba(37,99,235,0.5)',
                  }}
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Custom Delete Record Modal Portal for Detail Page */}
      {showDeleteModal && ReactDOM.createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999999,
          background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div style={{
            background: '#ffffff', borderRadius: 20, width: '100%', maxWidth: 420,
            padding: '24px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            border: '1px solid rgba(226, 232, 240, 0.8)', textAlign: 'center',
            position: 'relative',
          }}>
            <button
              type="button"
              onClick={() => { setShowDeleteModal(false); setDeleteRecordError(null); }}
              style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 6, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f1f5f9'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              <X size={18} />
            </button>

            <div style={{
              width: 56, height: 56, borderRadius: '50%', background: '#ffe4e6',
              color: '#e11d48', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              marginBottom: 16, boxShadow: '0 0 0 8px rgba(225, 29, 72, 0.08)'
            }}>
              <AlertTriangle size={28} />
            </div>

            <h3 className="font-display" style={{ margin: '0 0 8px 0', fontSize: 19, fontWeight: 700, color: '#0f172a' }}>
              Delete {meta.displayName}?
            </h3>

            <p style={{ margin: '0 0 20px 0', fontSize: '0.88rem', color: '#64748b', lineHeight: 1.5 }}>
              Are you sure you want to delete <strong style={{ color: '#0f172a' }}>"{recordTitle}"</strong>? This action cannot be undone.
            </p>

            {deleteRecordError && (
              <div style={{
                marginBottom: 16, padding: '10px 14px', borderRadius: 10,
                background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b',
                fontSize: '0.82rem', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8
              }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{deleteRecordError}</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="button"
                onClick={() => { setShowDeleteModal(false); setDeleteRecordError(null); }}
                disabled={deletingRecord}
                style={{
                  flex: 1, height: 44, borderRadius: 12, border: '1px solid #cbd5e1',
                  background: '#ffffff', color: '#334155', fontWeight: 600, fontSize: '0.88rem',
                  cursor: 'pointer', transition: 'all 0.15s ease'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteDetailPageRecord}
                disabled={deletingRecord}
                style={{
                  flex: 1, height: 44, borderRadius: 12, border: 'none',
                  background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                  color: '#ffffff', fontWeight: 600, fontSize: '0.88rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  boxShadow: '0 4px 12px rgba(225, 29, 72, 0.25)', transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => e.currentTarget.style.filter = 'brightness(1.1)'}
                onMouseLeave={(e) => e.currentTarget.style.filter = 'brightness(1)'}
              >
                {deletingRecord ? (
                  <span>Deleting…</span>
                ) : (
                  <>
                    <Trash2 size={16} />
                    <span>Delete Record</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Custom Lead Conversion Modal Portal */}
      {showConvertModal && ReactDOM.createPortal(
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999999,
          background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div style={{
            background: '#ffffff', borderRadius: 20, width: '100%', maxWidth: 400,
            padding: '24px 22px 20px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            border: '1px solid rgba(226, 232, 240, 0.8)', position: 'relative',
            textAlign: 'center',
          }}>
            <button
              type="button"
              onClick={() => { if (!converting) { setShowConvertModal(false); setConvertError(null); } }}
              disabled={converting}
              style={{ position: 'absolute', top: 14, right: 14, background: 'none', border: 'none', color: '#64748b', cursor: converting ? 'not-allowed' : 'pointer', padding: 6, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f1f5f9'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              <X size={18} />
            </button>

            <div style={{
              width: 52, height: 52, borderRadius: '50%', background: 'rgba(249,115,22,0.12)',
              color: '#f97316', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              marginBottom: 12, boxShadow: '0 0 0 6px rgba(249, 115, 22, 0.08)'
            }}>
              <Sparkles size={24} />
            </div>

            <h3 className="font-display" style={{ margin: '0 0 6px 0', fontSize: 18, fontWeight: 800, color: '#0f172a' }}>
              Convert Lead?
            </h3>

            <p style={{ margin: '0 0 20px 0', fontSize: '0.88rem', color: '#64748b', lineHeight: 1.5 }}>
              Are you sure you want to convert <strong style={{ color: '#0f172a' }}>"{recordTitle}"</strong> into Company, Contact, and Deal?
            </p>

            {convertError && (
              <div style={{
                marginBottom: 16, padding: '10px 14px', borderRadius: 10,
                background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b',
                fontSize: '0.82rem', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8
              }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{convertError}</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => { setShowConvertModal(false); setConvertError(null); }}
                disabled={converting}
                style={{
                  flex: 1, height: 42, borderRadius: 12, border: '1px solid #cbd5e1',
                  background: '#ffffff', color: '#334155', fontWeight: 700, fontSize: '0.88rem',
                  cursor: converting ? 'not-allowed' : 'pointer', transition: 'all 0.15s ease'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConvertLead}
                disabled={converting}
                style={{
                  flex: 1, height: 42, borderRadius: 12, border: 'none',
                  background: converting ? '#94a3b8' : 'linear-gradient(135deg, #f97316 0%, #ef4444 100%)',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.88rem',
                  cursor: converting ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  boxShadow: converting ? 'none' : '0 4px 14px rgba(249, 115, 22, 0.4)', transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => { if (!converting) e.currentTarget.style.filter = 'brightness(1.08)'; }}
                onMouseLeave={(e) => { if (!converting) e.currentTarget.style.filter = 'brightness(1)'; }}
              >
                {converting ? (
                  <span>Converting…</span>
                ) : (
                  <>
                    <Sparkles size={16} />
                    <span>Convert Lead</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {toastMessage && ReactDOM.createPortal(
        <div
          className="fade-in-up"
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 99999,
            background: (typeof toastMessage === 'object' && toastMessage.type === 'error') ? '#fef2f2' : '#ffffff',
            color: (typeof toastMessage === 'object' && toastMessage.type === 'error') ? '#991b1b' : '#0f172a',
            padding: '12px 20px',
            borderRadius: 14,
            boxShadow: (typeof toastMessage === 'object' && toastMessage.type === 'error')
              ? '0 10px 30px rgba(220, 38, 38, 0.2)'
              : '0 10px 30px rgba(0,0,0,0.12)',
            border: (typeof toastMessage === 'object' && toastMessage.type === 'error') ? '1.5px solid #fecaca' : '1.5px solid #a7f3d0',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: (typeof toastMessage === 'object' && toastMessage.type === 'error') ? '#fee2e2' : '#d1fae5',
              color: (typeof toastMessage === 'object' && toastMessage.type === 'error') ? '#dc2626' : '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {(typeof toastMessage === 'object' && toastMessage.type === 'error') ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          </div>
          <span>{typeof toastMessage === 'object' ? toastMessage.text : toastMessage}</span>
        </div>,
        document.body
      )}

      {showLinkFormModal && ReactDOM.createPortal(
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,.4)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 24, width: '100%', maxWidth: 440, boxShadow: '0 20px 40px -10px rgba(15,23,42,.2)', overflow: 'hidden' }}>
            <header style={{ padding: '24px', borderBottom: '1px solid #e2e8f0', position: 'relative' }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0f172a' }}>Link Existing Form</h3>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>Select a form to associate with this campaign.</p>
              <button
                onClick={() => { if (!linkingForm) setShowLinkFormModal(false); }}
                style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 6 }}
              >
                <X size={20} />
              </button>
            </header>
            <div style={{ padding: 24 }}>
              <label style={{ display: 'block', marginBottom: 8, fontSize: 13, fontWeight: 700, color: '#334155' }}>Select Form</label>
              <select
                value={selectedFormToLink}
                onChange={(e) => setSelectedFormToLink(e.target.value)}
                style={{
                  width: '100%', padding: '12px 14px', borderRadius: 12, border: '1.5px solid #e2e8f0',
                  fontSize: 14, color: '#0f172a', backgroundColor: '#f8fafc', outline: 'none'
                }}
              >
                <option value="">-- Choose a Form --</option>
                {allForms.filter(f => String(f.campaign_id) !== String(recordId) && String(f.data?.campaign_id) !== String(recordId)).map(f => (
                  <option key={f.id} value={f.id}>{f.name || 'Untitled Form'}</option>
                ))}
              </select>
            </div>
            <footer style={{ padding: '16px 24px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <button
                onClick={() => { if (!linkingForm) setShowLinkFormModal(false); }}
                style={{ padding: '10px 18px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
                disabled={linkingForm}
              >
                Cancel
              </button>
              <button
                onClick={handleLinkForm}
                style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: !selectedFormToLink ? '#cbd5e1' : 'linear-gradient(135deg, #6366f1, #a855f7)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: !selectedFormToLink ? 'not-allowed' : 'pointer', boxShadow: selectedFormToLink ? '0 8px 16px -8px rgba(99,102,241,0.5)' : 'none' }}
                disabled={!selectedFormToLink || linkingForm}
              >
                {linkingForm ? 'Linking...' : 'Link Form'}
              </button>
            </footer>
          </div>
        </div>,
        document.body
      )}

      {/* ── Add Contacts to Segment Modal ── */}
      <AddSegmentContactModal
        isOpen={showAddSegmentContactModal}
        onClose={() => setShowAddSegmentContactModal(false)}
        onSubmit={handleAddSegmentContactsSubmit}
        allContacts={allOrgContacts}
        existingSegmentContacts={segmentContacts}
        segmentName={record?.name || 'this segment'}
        adding={addingContacts}
        primaryGrad={C.primaryGrad}
      />

      {/* ── Import Contacts to Segment Modal ── */}
      <CSVFieldMappingModal
        open={showSegmentImportModal}
        onClose={() => setShowSegmentImportModal(false)}
        objectTypeId="contacts"
        objectDisplayName="Contact"
        orgId={currentUser?.organization_id || currentUser?.organizationId || organization?.id || company?.id}
        segmentContext={{
          segmentId: recordId,
          segmentName: record?.name || 'this segment',
        }}
        onImportComplete={() => {
          setShowSegmentImportModal(false);
          apiGet(`/api/segments/${recordId}/contacts`)
            .then((cts) => setSegmentContacts(Array.isArray(cts?.contacts) ? cts.contacts : (Array.isArray(cts) ? cts : [])))
            .catch(() => { });
          apiGet(`/api/segments/${recordId}`)
            .then((seg) => {
              if (seg) {
                setRecord((prev) => ({
                  ...prev,
                  ...seg,
                  data: {
                    ...(prev?.data || {}),
                    ...(seg?.data || {}),
                  },
                }));
              }
            })
            .catch(() => { });
        }}
      />

      {/* ── Remove Contact(s) from Segment Confirmation Modal ── */}
      {(contactsToRemoveFromSegment?.length > 0 || contactToRemoveFromSegment) && (() => {
        const activeRemovalContacts = contactsToRemoveFromSegment?.length > 0
          ? contactsToRemoveFromSegment
          : (contactToRemoveFromSegment ? [contactToRemoveFromSegment] : []);
        const isBulk = activeRemovalContacts.length > 1;
        const count = activeRemovalContacts.length;

        const handleDismissModal = () => {
          if (!removingSegmentContact) {
            setContactsToRemoveFromSegment(null);
            setContactToRemoveFromSegment(null);
          }
        };

        return ReactDOM.createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-segment-contact-title"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 10000,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
              animation: 'fadeIn 0.15s ease-out',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) handleDismissModal();
            }}
          >
            <div
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '24px',
                padding: '32px 28px 24px',
                maxWidth: isBulk ? '540px' : '480px',
                width: '100%',
                boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.35), 0 0 0 1px rgba(226, 232, 240, 0.8)',
                position: 'relative',
                textAlign: 'center',
              }}
            >
              {/* Close button */}
              <button
                type="button"
                onClick={handleDismissModal}
                disabled={removingSegmentContact}
                aria-label="Close dialog"
                style={{
                  position: 'absolute',
                  top: 16,
                  right: 16,
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: removingSegmentContact ? 'not-allowed' : 'pointer',
                  padding: 6,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  if (!removingSegmentContact) e.currentTarget.style.backgroundColor = '#f1f5f9';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <X size={18} />
              </button>

              {/* Glowing Icon */}
              <div
                style={{
                  width: 62,
                  height: 62,
                  borderRadius: '50%',
                  backgroundColor: '#fff1f2',
                  color: '#e11d48',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 18,
                  border: '1px solid #fecdd3',
                  boxShadow: '0 0 0 8px #ffe4e6',
                }}
              >
                <UserMinus size={28} />
              </div>

              {/* Title */}
              <h3
                id="remove-segment-contact-title"
                style={{
                  margin: '0 0 8px 0',
                  fontSize: '1.25rem',
                  fontWeight: 800,
                  color: '#0f172a',
                  letterSpacing: '-0.02em',
                }}
              >
                {isBulk ? `Remove ${count} Contacts from Segment?` : 'Remove Contact from Segment?'}
              </h3>

              {/* Description */}
              <p
                style={{
                  margin: '0 0 20px 0',
                  fontSize: '0.92rem',
                  color: '#475569',
                  lineHeight: 1.5,
                  fontWeight: 500,
                }}
              >
                {isBulk ? (
                  <>
                    Are you sure you want to remove these <strong style={{ color: '#0f172a', fontWeight: 700 }}>{count} contacts</strong> from{' '}
                    <strong style={{ color: '#0f172a', fontWeight: 700 }}>
                      {record?.name || record?.data?.name || 'this segment'}
                    </strong>?
                  </>
                ) : (
                  <>
                    Are you sure you want to remove this contact from{' '}
                    <strong style={{ color: '#0f172a', fontWeight: 700 }}>
                      {record?.name || record?.data?.name || 'this segment'}
                    </strong>?
                  </>
                )}
              </p>

              {/* Contact Preview Area */}
              {!isBulk ? (
                <div
                  style={{
                    backgroundColor: '#f8fafc',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: '16px',
                    padding: '14px 18px',
                    marginBottom: 18,
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                  }}
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, #6366f1, #a855f7)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 15,
                      fontWeight: 800,
                      flexShrink: 0,
                      boxShadow: '0 4px 12px rgba(99, 102, 241, 0.25)',
                    }}
                  >
                    {(() => {
                      const name = activeRemovalContacts[0]?.name || `${activeRemovalContacts[0]?.first_name || ''} ${activeRemovalContacts[0]?.last_name || ''}`.trim() || 'C';
                      return name.split(' ').map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
                    })()}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.95rem',
                        color: '#0f172a',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeRemovalContacts[0]?.name || `${activeRemovalContacts[0]?.first_name || ''} ${activeRemovalContacts[0]?.last_name || ''}`.trim() || 'Unnamed Contact'}
                    </div>
                    {(activeRemovalContacts[0]?.email || activeRemovalContacts[0]?.data?.email) && (
                      <div
                        style={{
                          fontSize: '0.82rem',
                          color: '#64748b',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          marginTop: 2,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        <Mail size={12} />
                        {activeRemovalContacts[0].email || activeRemovalContacts[0].data?.email}
                      </div>
                    )}
                    {(activeRemovalContacts[0]?.company_name || activeRemovalContacts[0]?.data?.company_name) && (
                      <div
                        style={{
                          fontSize: '0.8rem',
                          color: '#475569',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          marginTop: 2,
                          fontWeight: 600,
                        }}
                      >
                        <Building2 size={12} />
                        {activeRemovalContacts[0].company_name || activeRemovalContacts[0].data?.company_name}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    border: '1.5px solid #e2e8f0',
                    borderRadius: '16px',
                    backgroundColor: '#f8fafc',
                    marginBottom: 18,
                    overflow: 'hidden',
                    textAlign: 'left',
                  }}
                >
                  <div
                    style={{
                      padding: '8px 14px',
                      background: '#f1f5f9',
                      borderBottom: '1px solid #e2e8f0',
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#64748b',
                      textTransform: 'uppercase',
                      letterSpacing: '.06em',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span>Selected Contacts</span>
                    <span style={{ background: '#e2e8f0', padding: '2px 8px', borderRadius: 999, color: '#334155' }}>
                      {count} Total
                    </span>
                  </div>
                  <div style={{ maxHeight: 200, overflowY: 'auto', padding: '6px 8px' }}>
                    {activeRemovalContacts.map((ct) => {
                      const name = ct.name || `${ct.first_name || ''} ${ct.last_name || ''}`.trim() || 'Unnamed Contact';
                      const initials = name.split(' ').map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'C';
                      const email = ct.email || ct.data?.email;
                      const company = ct.company_name || ct.data?.company_name;
                      return (
                        <div
                          key={ct.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '6px 8px',
                            borderRadius: 10,
                            borderBottom: '1px solid #f1f5f9',
                          }}
                        >
                          <div
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 8,
                              background: 'linear-gradient(135deg, #6366f1, #a855f7)',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 11,
                              fontWeight: 800,
                              flexShrink: 0,
                            }}
                          >
                            {initials}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {name}
                            </div>
                            {(email || company) && (
                              <div style={{ fontSize: 11, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {email || company}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Note banner */}
              <div
                style={{
                  backgroundColor: '#eff6ff',
                  border: '1px solid #dbeafe',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  marginBottom: 24,
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  fontSize: '0.8rem',
                  color: '#1e40af',
                  lineHeight: 1.45,
                }}
              >
                <div style={{ marginTop: 1, flexShrink: 0 }}>
                  <AlertTriangle size={15} color="#3b82f6" />
                </div>
                <div>
                  {isBulk
                    ? 'These contacts will only be unlinked from this segment. The contact records themselves will remain intact in your CRM.'
                    : 'This contact will only be unlinked from this segment. The contact record itself will remain intact in your CRM.'}
                </div>
              </div>

              {/* Modal Actions */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  justifyContent: 'flex-end',
                }}
              >
                <button
                  type="button"
                  onClick={handleDismissModal}
                  disabled={removingSegmentContact}
                  style={{
                    flex: 1,
                    padding: '12px 18px',
                    borderRadius: '12px',
                    border: '1.5px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#475569',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    cursor: removingSegmentContact ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!removingSegmentContact) {
                      e.currentTarget.style.backgroundColor = '#f8fafc';
                      e.currentTarget.style.borderColor = '#cbd5e1';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#ffffff';
                    e.currentTarget.style.borderColor = '#e2e8f0';
                  }}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleConfirmRemoveSegmentContact}
                  disabled={removingSegmentContact}
                  style={{
                    flex: 1.25,
                    padding: '12px 20px',
                    borderRadius: '12px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                    color: '#ffffff',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    cursor: removingSegmentContact ? 'not-allowed' : 'pointer',
                    boxShadow: '0 8px 18px -4px rgba(225, 29, 72, 0.45)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!removingSegmentContact) {
                      e.currentTarget.style.filter = 'brightness(1.08)';
                      e.currentTarget.style.transform = 'translateY(-1px)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.filter = 'none';
                    e.currentTarget.style.transform = 'none';
                  }}
                >
                  {removingSegmentContact ? (
                    <>
                      <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} />
                      Removing...
                    </>
                  ) : (
                    <>
                      <UserMinus size={16} />
                      {isBulk ? `Remove ${count} Contacts` : 'Remove Contact'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* ── Page Layout Drag & Drop Modal ── */}
      <PageLayoutModal
        isOpen={Boolean(showPageLayoutModal)}
        onClose={() => setShowPageLayoutModal(false)}
        objectTypeId={objectTypeId}
        displayName={meta?.displayName || objectTypeId}
        availableFields={getAllMergedFields(meta?.fields || [], record, objectTypeId)}
        onLayoutSaved={() => {
          setLayoutTick((prev) => prev + 1);
          setShowPageLayoutModal(false);
          showToast('Page layout updated successfully!', 'success');
        }}
      />
    </>
  );
}

/* ── Optimized Add Contacts to Segment Modal Sub-Component ── */
const SEGMENT_MODAL_PAGE_SIZE = 50;

function AddSegmentContactModal({
  isOpen,
  onClose,
  onSubmit,
  allContacts = [],
  existingSegmentContacts = [],
  segmentName = 'this segment',
  adding = false,
  primaryGrad = 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
}) {
  const [rawSearch, setRawSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [page, setPage] = useState(1);

  // Reset local state when modal opens
  useEffect(() => {
    if (isOpen) {
      setRawSearch('');
      setDebouncedSearch('');
      setSelectedIds(new Set());
      setPage(1);
    }
  }, [isOpen]);

  // Debounce search input by 250ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(rawSearch);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [rawSearch]);

  // O(1) Set of existing Segment members
  const existingMemberSet = useMemo(() => {
    const s = new Set();
    if (Array.isArray(existingSegmentContacts)) {
      existingSegmentContacts.forEach((c) => {
        if (c?.id) s.add(String(c.id));
      });
    }
    return s;
  }, [existingSegmentContacts]);

  // Available contacts (excluding existing members)
  const availableContacts = useMemo(() => {
    if (!Array.isArray(allContacts)) return [];
    return allContacts.filter((c) => c?.id && !existingMemberSet.has(String(c.id)));
  }, [allContacts, existingMemberSet]);

  // Filtered contacts based on search query
  const filteredContacts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return availableContacts;
    return availableContacts.filter((c) => {
      const name = (c.name || `${c.first_name || ''} ${c.last_name || ''}`).toLowerCase();
      const email = (c.email || c.data?.email || '').toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  }, [availableContacts, debouncedSearch]);

  // Pagination / Windowing
  const totalPages = Math.max(1, Math.ceil(filteredContacts.length / SEGMENT_MODAL_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const visibleContacts = useMemo(() => {
    const start = (currentPage - 1) * SEGMENT_MODAL_PAGE_SIZE;
    return filteredContacts.slice(start, start + SEGMENT_MODAL_PAGE_SIZE);
  }, [filteredContacts, currentPage]);

  // O(1) Checkbox toggle
  const handleToggleContact = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allVisibleSelected = useMemo(() => {
    if (visibleContacts.length === 0) return false;
    return visibleContacts.every((c) => selectedIds.has(c.id));
  }, [visibleContacts, selectedIds]);

  const handleToggleSelectPage = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleContacts.forEach((c) => next.delete(c.id));
      } else {
        visibleContacts.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }, [allVisibleSelected, visibleContacts]);

  const handleSubmit = useCallback(() => {
    if (selectedIds.size === 0 || adding) return;
    onSubmit(Array.from(selectedIds));
  }, [selectedIds, adding, onSubmit]);

  if (!isOpen) return null;

  const startIdx = filteredContacts.length > 0 ? (currentPage - 1) * SEGMENT_MODAL_PAGE_SIZE + 1 : 0;
  const endIdx = Math.min(currentPage * SEGMENT_MODAL_PAGE_SIZE, filteredContacts.length);

  return ReactDOM.createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 99999,
      background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
    }}>
      <div style={{
        background: '#ffffff', borderRadius: 20, width: '100%', maxWidth: 580,
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', overflow: 'hidden',
        display: 'flex', flexDirection: 'column', maxHeight: '85vh',
        border: '1px solid #e2e8f0',
      }}>
        {/* Header */}
        <header style={{
          padding: '18px 24px', borderBottom: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: '#f8fafc',
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0f172a' }}>
              Add Contacts to Segment
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Select existing contacts to associate with {segmentName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={adding}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: 4 }}
          >
            <X size={18} />
          </button>
        </header>

        {/* Search Bar */}
        <div style={{ padding: '14px 24px 10px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
            borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc'
          }}>
            <Search size={15} color="#94a3b8" />
            <input
              type="text"
              placeholder="Search contacts by name or email..."
              value={rawSearch}
              onChange={(e) => setRawSearch(e.target.value)}
              style={{
                border: 'none', background: 'transparent', outline: 'none',
                fontSize: 13.5, width: '100%', color: '#1e293b'
              }}
            />
            {rawSearch && (
              <button
                type="button"
                onClick={() => setRawSearch('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 2 }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginTop: 8, fontSize: 12, color: '#64748b', fontWeight: 600
          }}>
            <div>
              {filteredContacts.length > 0 ? (
                <>Showing {startIdx}–{endIdx} of {filteredContacts.length} contacts</>
              ) : (
                <>0 contacts found</>
              )}
            </div>
            {visibleContacts.length > 0 && (
              <button
                type="button"
                onClick={handleToggleSelectPage}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: '#6366f1', fontSize: 12, fontWeight: 700,
                  display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0
                }}
              >
                {allVisibleSelected ? (
                  <><CheckSquare size={13} /> Deselect Page</>
                ) : (
                  <><Square size={13} /> Select Page</>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Contact List */}
        <div style={{
          flex: 1, overflowY: 'auto', padding: '12px 24px',
          display: 'flex', flexDirection: 'column', gap: 6, minHeight: 220
        }}>
          {visibleContacts.map((c) => {
            const isChecked = selectedIds.has(c.id);
            const cName = c.name || `${c.first_name || ''} ${c.last_name || ''}`.trim() || 'Unnamed Contact';
            const cEmail = c.email || c.data?.email || '';

            return (
              <label
                key={c.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                  borderRadius: 10, border: `1px solid ${isChecked ? '#818cf8' : '#e2e8f0'}`,
                  background: isChecked ? '#eef2ff' : '#ffffff',
                  cursor: 'pointer', transition: 'all 0.15s ease'
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleContact(c.id)}
                  style={{ width: 16, height: 16, accentColor: '#6366f1' }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#1e293b' }}>
                    {cName}
                  </div>
                  {cEmail && (
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      {cEmail}
                    </div>
                  )}
                </div>
              </label>
            );
          })}

          {availableContacts.length === 0 && (
            <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8', fontSize: 13.5 }}>
              All available contacts are already associated with this segment.
            </div>
          )}

          {availableContacts.length > 0 && filteredContacts.length === 0 && (
            <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8', fontSize: 13.5 }}>
              No contacts matching "{debouncedSearch}".
            </div>
          )}
        </div>

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14,
            padding: '8px 24px', background: '#f8fafc', borderTop: '1px solid #f1f5f9',
            fontSize: 12.5, color: '#475569', fontWeight: 600
          }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '4px 10px', borderRadius: 6, border: '1px solid #cbd5e1',
                background: '#fff', cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                opacity: currentPage <= 1 ? 0.5 : 1, fontSize: 12, fontWeight: 600
              }}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <span>Page {currentPage} of {totalPages}</span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '4px 10px', borderRadius: 6, border: '1px solid #cbd5e1',
                background: '#fff', cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
                opacity: currentPage >= totalPages ? 0.5 : 1, fontSize: 12, fontWeight: 600
              }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        )}

        {/* Footer */}
        <footer style={{
          padding: '16px 24px', background: '#f8fafc', borderTop: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between'
        }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#64748b' }}>
            {selectedIds.size} contact(s) selected
          </span>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={adding}
              style={{
                padding: '8px 16px', borderRadius: 10, border: '1px solid #cbd5e1',
                background: '#fff', color: '#475569', fontSize: 13.5, fontWeight: 700, cursor: 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={selectedIds.size === 0 || adding}
              style={{
                padding: '8px 18px', borderRadius: 10, border: 'none',
                background: selectedIds.size === 0 ? '#cbd5e1' : primaryGrad,
                color: '#fff', fontSize: 13.5, fontWeight: 700,
                cursor: selectedIds.size === 0 || adding ? 'not-allowed' : 'pointer',
              }}
            >
              {adding ? 'Adding...' : 'Add Selected'}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}

export default DetailPage;

