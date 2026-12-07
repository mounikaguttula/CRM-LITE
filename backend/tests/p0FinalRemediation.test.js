'use strict';
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET = 'test_secret_key_for_p0_final_remediation_suite_32';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

const ADMIN_ROLE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EXEC_ROLE_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const EXEC_ROLE_B = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const USER_ADMIN_A = '10000000-0000-4000-8000-000000000001';
const USER_EXEC_A1 = '10000000-0000-4000-8000-000000000002';
const USER_EXEC_A2 = '10000000-0000-4000-8000-000000000003';
const USER_EXEC_B1 = '20000000-0000-4000-8000-000000000001';

const LEAD_TYPE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CAMPAIGN_TYPE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SECRET_FIELD_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
const PUBLIC_FIELD_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff2';
const READONLY_FIELD_ID = 'ffffffff-ffff-4fff-8fff-fffffffffff3';

let dbState;
let capturedOrFilters = [];

function resetDb() {
  capturedOrFilters = [];
  dbState = {
    organization: [
      { id: ORG_A, organization_name: 'Org Alpha', organization_code: 'ALPHA', subscription_plan: 'enterprise', status: 'active' },
      { id: ORG_B, organization_name: 'Org Beta', organization_code: 'BETA', subscription_plan: 'pro', status: 'active' },
    ],
    roles: [
      { id: ADMIN_ROLE_A, organization_id: ORG_A, role_name: 'Administrator', is_system: true },
      { id: EXEC_ROLE_A, organization_id: ORG_A, role_name: 'CRM Executive', is_system: false },
      { id: EXEC_ROLE_B, organization_id: ORG_B, role_name: 'Org B Custom Role', is_system: false },
    ],
    users: [
      { id: USER_ADMIN_A, organization_id: ORG_A, first_name: 'Alice', last_name: 'Admin', email: 'alice@orga.test', role_id: ADMIN_ROLE_A, status: 'active' },
      { id: USER_EXEC_A1, organization_id: ORG_A, first_name: 'Bob', last_name: 'Exec', email: 'bob@orga.test', role_id: EXEC_ROLE_A, status: 'active' },
      { id: USER_EXEC_A2, organization_id: ORG_A, first_name: 'Cara', last_name: 'Exec2', email: 'cara@orga.test', role_id: EXEC_ROLE_A, status: 'active' },
      { id: USER_EXEC_B1, organization_id: ORG_B, first_name: 'Eve', last_name: 'Beta', email: 'eve@orgb.test', role_id: EXEC_ROLE_B, status: 'active' },
    ],
    object_type_definitions: [
      { id: LEAD_TYPE_ID, organization_id: ORG_A, api_name: 'lead', display_name: 'Leads', is_system: true, is_active: true },
      { id: CAMPAIGN_TYPE_ID, organization_id: ORG_A, api_name: 'campaign', display_name: 'Campaigns', is_system: true, is_active: true },
    ],
    field_definitions: [
      { id: PUBLIC_FIELD_ID, organization_id: ORG_A, object_type_id: LEAD_TYPE_ID, api_name: 'email', display_name: 'Email', field_type: 'email', is_active: true },
      { id: SECRET_FIELD_ID, organization_id: ORG_A, object_type_id: LEAD_TYPE_ID, api_name: 'secret_notes', display_name: 'Secret Notes', field_type: 'text', is_active: true },
      { id: READONLY_FIELD_ID, organization_id: ORG_A, object_type_id: LEAD_TYPE_ID, api_name: 'credit_score', display_name: 'Credit Score', field_type: 'number', is_active: true },
    ],
    object_permissions: [
      {
        role_id: EXEC_ROLE_A,
        object_type_id: LEAD_TYPE_ID,
        can_create: true,
        can_read: true,
        can_update: true,
        can_delete: true,
        view_all: true,
        modify_all: false,
      },
    ],
    field_permissions: [
      { role_id: EXEC_ROLE_A, field_id: PUBLIC_FIELD_ID, can_read: true, can_create: true, can_edit: true },
      { role_id: EXEC_ROLE_A, field_id: SECRET_FIELD_ID, can_read: false, can_create: false, can_edit: false },
      { role_id: EXEC_ROLE_A, field_id: READONLY_FIELD_ID, can_read: true, can_create: false, can_edit: false },
    ],
    organization_role_hierarchies: [],
    universal_table: [
      {
        id: '30000000-0000-4000-8000-000000000001',
        organization_id: ORG_A,
        object_type_id: LEAD_TYPE_ID,
        name: 'Bob Own Lead',
        status: 'Open',
        owner_id: USER_EXEC_A1,
        is_deleted: false,
        data: { name: 'Bob Own Lead', email: 'lead1@test.com', secret_notes: 'TOP_SECRET', credit_score: 750, status: 'Open' },
      },
      {
        id: '30000000-0000-4000-8000-000000000002',
        organization_id: ORG_A,
        object_type_id: LEAD_TYPE_ID,
        name: 'Cara Lead',
        status: 'Open',
        owner_id: USER_EXEC_A2,
        is_deleted: false,
        data: { name: 'Cara Lead', email: 'lead2@test.com', secret_notes: 'OTHER_SECRET', credit_score: 680, status: 'Open' },
      },
      {
        id: '40000000-0000-4000-8000-000000000001',
        organization_id: ORG_A,
        object_type_id: CAMPAIGN_TYPE_ID,
        name: 'Spring Promo',
        status: 'Sent',
        owner_id: USER_ADMIN_A,
        is_deleted: false,
        data: { name: 'Spring Promo', status: 'Sent', opened_count: 0, tracking: [{ email: 'target@test.com', status: 'Sent' }] },
      },
    ],
  };
}

function createQueryBuilder(table) {
  const filters = [];
  let op = 'select';
  let insertPayload = null;
  let updatePayload = null;
  let selectCols = '*';

  const matches = (row) => filters.every((f) => {
    if (f.type === 'eq') return row[f.col] === f.val;
    if (f.type === 'neq') return row[f.col] !== f.val;
    if (f.type === 'in') return Array.isArray(f.vals) && f.vals.includes(row[f.col]);
    if (f.type === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
    if (f.type === 'ilike') {
      const pattern = String(f.val).replace(/%/g, '').toLowerCase();
      if (f.col === 'data->>form_url') return String(row.data?.form_url || '').toLowerCase().includes(pattern);
      return String(row[f.col] || '').toLowerCase().includes(pattern);
    }
    if (f.type === 'or') {
      return f.expr.split(',').some((part) => {
        const [col, cmp, val] = part.split('.');
        if (cmp === 'eq') return row[col] === val;
        if (cmp === 'is' && val === 'null') return row[col] === null || row[col] === undefined;
        return false;
      });
    }
    return true;
  });

  const hydrate = (row) => {
    if (!row) return null;
    const copy = { ...row };
    if (table === 'users') {
      copy.organization = dbState.organization.find((o) => o.id === row.organization_id) || null;
      copy.roles = dbState.roles.find((r) => r.id === row.role_id) || null;
    }
    return copy;
  };

  const execute = async () => {
    const rows = dbState[table] || [];
    if (op === 'insert') {
      const toInsert = Array.isArray(insertPayload) ? insertPayload : [insertPayload];
      const inserted = toInsert.map((item) => {
        const row = { id: item.id || crypto.randomUUID(), created_at: new Date().toISOString(), ...item };
        rows.push(row);
        return hydrate(row);
      });
      return { data: Array.isArray(insertPayload) ? inserted : inserted[0], error: null };
    }
    if (op === 'update') {
      const updated = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (matches(rows[i])) {
          rows[i] = { ...rows[i], ...updatePayload };
          updated.push(hydrate(rows[i]));
        }
      }
      return { data: updated, error: null };
    }
    if (op === 'delete') {
      const remaining = [];
      const deleted = [];
      for (const r of rows) {
        if (matches(r)) deleted.push(hydrate(r));
        else remaining.push(r);
      }
      dbState[table] = remaining;
      return { data: deleted, error: null };
    }
    const matched = rows.filter(matches).map(hydrate);
    return { data: matched, count: matched.length, error: null };
  };

  const builder = {
    select(cols = '*') { selectCols = cols; return builder; },
    insert(payload) { op = 'insert'; insertPayload = payload; return builder; },
    update(payload) { op = 'update'; updatePayload = payload; return builder; },
    delete() { op = 'delete'; return builder; },
    eq(col, val) { filters.push({ type: 'eq', col, val }); return builder; },
    neq(col, val) { filters.push({ type: 'neq', col, val }); return builder; },
    in(col, vals) { filters.push({ type: 'in', col, vals }); return builder; },
    is(col, val) { filters.push({ type: 'is', col, val }); return builder; },
    ilike(col, val) { filters.push({ type: 'ilike', col, val }); return builder; },
    or(expr) {
      if (table === 'universal_table') capturedOrFilters.push(expr);
      filters.push({ type: 'or', expr });
      return builder;
    },
    order() { return builder; },
    range() { return builder; },
    limit() { return builder; },
    async single() {
      const res = await execute();
      if (res.error) return res;
      const row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (!row) return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
      return { data: row, error: null };
    },
    async maybeSingle() {
      const res = await execute();
      if (res.error) return res;
      const row = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
      return { data: row, error: null };
    },
    then(resolve, reject) {
      return execute().then(resolve, reject);
    },
  };
  return builder;
}

const supabasePath = require.resolve('../config/supabase');
require.cache[supabasePath] = {
  id: supabasePath,
  filename: supabasePath,
  loaded: true,
  exports: {
    from: (table) => createQueryBuilder(table),
    rpc: async () => ({ data: null, error: null }),
  },
};

const metadataService = require('../services/metadataService');
const objectService = require('../services/objectService');
const roleService = require('../services/roleService');
const userService = require('../services/userService');
const objectController = require('../controllers/objectController');
const campaignController = require('../controllers/campaignController');
const publicController = require('../controllers/publicController');
const companyRoutes = require('../routes/companyRoutes');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    writeHead(code, headers) { this.statusCode = code; this.headers = headers || {}; },
    end(buf) { this.body = buf; return this; },
  };
}

describe('Final P0 Security Remediation Suite (F-06, F-09, F-03, F-07, F-04, F-10)', () => {
  beforeEach(() => {
    resetDb();
  });

  describe('F-06: Separate viewAll from modifyAll', () => {
    it('allows viewAll=true user to read others records but denies update/delete without modifyAll=true', async () => {
      const execUser = { id: USER_EXEC_A1, organization_id: ORG_A };
      const ownRecord = { id: '30000000-0000-4000-8000-000000000001', owner_id: USER_EXEC_A1 };
      const otherRecord = { id: '30000000-0000-4000-8000-000000000002', owner_id: USER_EXEC_A2 };

      // Can read other user's record with viewAll=true
      await metadataService.checkPermission(execUser, 'lead', 'read', otherRecord);

      // Can update & delete own record
      await metadataService.checkPermission(execUser, 'lead', 'update', ownRecord);
      await metadataService.checkPermission(execUser, 'lead', 'delete', ownRecord);

      // Cannot update or delete another user's record when modifyAll=false
      await assert.rejects(
        () => metadataService.checkPermission(execUser, 'lead', 'update', otherRecord),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => metadataService.checkPermission(execUser, 'lead', 'delete', otherRecord),
        (err) => err.statusCode === 403
      );
    });

    it('bulkDeleteRecords with viewAll=true, modifyAll=false only deletes owned records', async () => {
      const result = await objectService.bulkDeleteRecords(
        'lead',
        ['30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002'],
        ORG_A,
        { id: USER_EXEC_A1, organization_id: ORG_A }
      );

      assert.equal(result.summary.deleted, 1);
      assert.deepEqual(result.deletedIds, ['30000000-0000-4000-8000-000000000001']);
      const bobLead = dbState.universal_table.find((r) => r.id === '30000000-0000-4000-8000-000000000001');
      const caraLead = dbState.universal_table.find((r) => r.id === '30000000-0000-4000-8000-000000000002');
      assert.equal(bobLead === undefined || bobLead.is_deleted === true, true);
      assert.equal(caraLead.is_deleted, false);
    });
  });

  describe('F-09: Admin guard on PUT /company & PUT /organization', () => {
    it('rejects non-admin user with 403 and allows Administrator', async () => {
      const putLayer = companyRoutes.stack.find(
        (layer) => layer.route && layer.route.path === '/company' && layer.route.methods.put
      );
      assert.ok(putLayer, 'PUT /company route must exist on companyRoutes');
      const handler = putLayer.route.stack[putLayer.route.stack.length - 1].handle;

      const nonAdminRes = createMockRes();
      await handler(
        {
          user: { id: USER_EXEC_A1, organization_id: ORG_A, email: 'bob@orga.test' },
          body: { name: 'Hacked Org' },
        },
        nonAdminRes
      );
      assert.equal(nonAdminRes.statusCode, 403);
      assert.equal(dbState.organization.find((o) => o.id === ORG_A).organization_name, 'Org Alpha');

      const adminRes = createMockRes();
      await handler(
        {
          user: { id: USER_ADMIN_A, organization_id: ORG_A, email: 'alice@orga.test' },
          body: { name: 'Org Alpha Updated' },
        },
        adminRes
      );
      assert.equal(adminRes.statusCode, 200);
      assert.equal(dbState.organization.find((o) => o.id === ORG_A).organization_name, 'Org Alpha Updated');
    });
  });

  describe('F-03: Organization-scoped users & roles queries', () => {
    it('counts only same-org users in getRolesByOrganization and blocks cross-org getRoleDetails', async () => {
      const rolesA = await roleService.getRolesByOrganization(ORG_A);
      const execRoleA = rolesA.find((r) => r.id === EXEC_ROLE_A);
      assert.ok(execRoleA);
      assert.equal(execRoleA.user_count, 2);
      assert.equal(rolesA.some((r) => r.id === EXEC_ROLE_B), false);

      await assert.rejects(
        () => roleService.getRoleDetails(ORG_A, EXEC_ROLE_B),
        (err) => err.statusCode === 404
      );
    });

    it('rejects cross-org role_id in userService.updateUser with 400 and scopes getPermittedUserIdsForScope', async () => {
      await assert.rejects(
        () => userService.updateUser(ORG_A, USER_EXEC_A1, { role_id: EXEC_ROLE_B }),
        (err) => err.statusCode === 400
      );

      dbState.roles.push({
        id: 'dddd0000-0000-4000-8000-000000000001',
        organization_id: ORG_A,
        role_name: 'Sales Rep',
        parent_role_id: EXEC_ROLE_A,
        is_system: false,
      });
      await metadataService.invalidateMetadataCache(ORG_A);
      delete require.cache[require.resolve('../services/roleService')];
      const roleService = require('../services/roleService');
      const rolesAfter = await roleService.getRolesByOrganization(ORG_A);
      assert.ok(rolesAfter.some((r) => r.id === 'dddd0000-0000-4000-8000-000000000001'));
      const permittedIds = await metadataService.getPermittedUserIdsForScope(
        { id: USER_EXEC_A1, organization_id: ORG_A },
        'group',
        'lead'
      );
      assert.ok(Array.isArray(permittedIds));
      assert.equal(permittedIds.includes(USER_EXEC_A1), true);
      assert.equal(permittedIds.includes(USER_EXEC_B1), false);
    });
  });

  describe('F-07: Backend Field-Level Security (FLS)', () => {
    it('strips unreadable fields on getRecordById and blocks non-writable fields on createRecord/updateRecord', async () => {
      const reqGet = {
        params: { objectType: 'lead', id: '30000000-0000-4000-8000-000000000001' },
        user: { id: USER_EXEC_A1, organization_id: ORG_A },
      };
      const resGet = createMockRes();
      await objectController.getRecordById(reqGet, resGet, (e) => { throw e; });

      assert.equal(resGet.statusCode, 200);
      assert.equal(resGet.body.data.email, 'lead1@test.com');
      assert.equal(resGet.body.data.credit_score, 750);
      assert.equal('secret_notes' in resGet.body.data, false);

      const reqCreate = {
        params: { objectType: 'lead' },
        user: { id: USER_EXEC_A1, organization_id: ORG_A },
        headers: {},
        body: {
          name: 'New Lead',
          email: 'new@test.com',
          secret_notes: 'INJECTED_SECRET',
          credit_score: 999,
        },
      };
      const resCreate = createMockRes();
      await objectController.createRecord(reqCreate, resCreate, (e) => { throw e; });

      assert.equal(resCreate.statusCode, 201);
      assert.equal(resCreate.body.data.email, 'new@test.com');
      assert.equal('secret_notes' in resCreate.body.data, false);
      assert.equal('credit_score' in resCreate.body.data, false);

      const createdRow = dbState.universal_table.find((r) => r.id === resCreate.body.data.id);
      assert.equal(createdRow.data.secret_notes, undefined);
      assert.equal(createdRow.data.credit_score, undefined);
    });
  });

  describe('F-04: HMAC-signed public campaign form & open tracking', () => {
    it('rejects forged/missing sig on submitCampaignForm with 403 and accepts valid sig', async () => {
      const campaignId = '40000000-0000-4000-8000-000000000001';

      const badRes = createMockRes();
      await publicController.submitCampaignForm(
        {
          body: { org_id: ORG_A, campaign_id: campaignId, sig: 'forged_sig', name: 'Attacker', email: 'a@test.com' },
          query: {},
        },
        badRes,
        (e) => { throw e; }
      );
      assert.equal(badRes.statusCode, 403);
      assert.equal(dbState.universal_table.filter((r) => r.object_type_id === LEAD_TYPE_ID).length, 2);

      const validSig = campaignController.signCampaignToken(campaignId, ORG_A);
      const goodRes = createMockRes();
      await publicController.submitCampaignForm(
        {
          body: { org_id: ORG_A, campaign_id: campaignId, sig: validSig, name: 'Valid Lead', email: 'target@test.com' },
          query: {},
        },
        goodRes,
        (e) => { throw e; }
      );
      assert.equal(goodRes.statusCode, 201);
      const campaign = dbState.universal_table.find((r) => r.id === campaignId);
      assert.equal(campaign.status, 'Form Submitted');
    });

    it('ignores forged sig on trackOpen and updates only when sig is valid', async () => {
      const campaignId = '40000000-0000-4000-8000-000000000001';

      const forgedRes = createMockRes();
      await campaignController.trackOpen(
        { query: { campaign_id: campaignId, org_id: ORG_A, sig: 'bad', email: 'target@test.com' } },
        forgedRes,
        (e) => { throw e; }
      );
      assert.equal(forgedRes.statusCode, 200);
      assert.equal(dbState.universal_table.find((r) => r.id === campaignId).status, 'Sent');

      const validSig = campaignController.signCampaignToken(campaignId, ORG_A);
      const validRes = createMockRes();
      await campaignController.trackOpen(
        { query: { campaign_id: campaignId, org_id: ORG_A, sig: validSig, email: 'target@test.com' } },
        validRes,
        (e) => { throw e; }
      );
      assert.equal(validRes.statusCode, 200);
      assert.equal(dbState.universal_table.find((r) => r.id === campaignId).status, 'Opened');
    });

    it('rejects submitCampaignForm without campaign_id or sig with 403', async () => {
      const noCampaignRes = createMockRes();
      await publicController.submitCampaignForm(
        {
          body: { org_id: ORG_A, name: 'Unauth Lead', email: 'unauth@test.com' },
          query: {},
        },
        noCampaignRes,
        (e) => { throw e; }
      );
      assert.equal(noCampaignRes.statusCode, 403);
      assert.equal(noCampaignRes.body?.message, 'Invalid or missing campaign signature.');

      const noSigRes = createMockRes();
      await publicController.submitCampaignForm(
        {
          body: { org_id: ORG_A, campaign_id: '40000000-0000-4000-8000-000000000001', name: 'No Sig Lead', email: 'nosig@test.com' },
          query: {},
        },
        noSigRes,
        (e) => { throw e; }
      );
      assert.equal(noSigRes.statusCode, 403);
      assert.equal(noSigRes.body?.message, 'Invalid or missing campaign signature.');
    });
  });

  describe('F-09: Currency parsing in objectService.parseNumericValue', () => {
    it('parses dollar-prefixed and formatted numeric strings cleanly', () => {
      assert.equal(objectService.parseNumericValue('$50,000'), 50000);
      assert.equal(objectService.parseNumericValue('USD 1,250.50'), 1250.5);
      assert.equal(objectService.parseNumericValue('€50K'), 50000);
    });
  });

  describe('Batch 2: Bulk Upsert Ownership & Metadata Fallback Security', () => {
    it('rejects bulk upsert row owned by another user when modifyAll=false and does not modify it', async () => {
      const caraLeadId = '30000000-0000-4000-8000-000000000002';
      const beforeLead = dbState.universal_table.find((r) => r.id === caraLeadId);
      const originalName = beforeLead.name;

      const req = {
        params: { objectType: 'lead' },
        user: { id: USER_EXEC_A1, organization_id: ORG_A },
        query: {},
        headers: {},
        body: [
          { id: caraLeadId, name: 'Hijacked Lead Name', email: 'cara-lead@orga.test' },
        ],
      };
      const res = createMockRes();
      await objectController.createRecord(req, res, (e) => { throw e; });

      assert.equal(res.statusCode, 400);
      assert.equal(res.body.failedCount, 1);
      assert.equal(res.body.updatedCount, 0);
      assert.match(String(res.body.errors?.[0]?.error || ''), /Access Denied/i);

      const afterLead = dbState.universal_table.find((r) => r.id === caraLeadId);
      assert.equal(afterLead.name, originalName);
    });

    it('rejects non-admin checkPermission on object_definition and validation_rule with 403', async () => {
      const execUser = { id: USER_EXEC_A1, organization_id: ORG_A };

      await assert.rejects(
        () => metadataService.checkPermission(execUser, 'object_definition', 'create'),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => metadataService.checkPermission(execUser, 'validation_rule', 'create'),
        (err) => err.statusCode === 403
      );
    });
  });

  describe('F-10: PostgREST .or() status filter sanitization', () => {
    it('strips PostgREST operator delimiters from status filter before .or()', async () => {
      assert.equal(objectService.sanitizePostgrestFilter('Open,status.eq.Closed,id.neq.0()\\'), 'Openstatus.eq.Closedid.neq.0');

      await objectService.listRecords('lead', ORG_A, { status: 'Open,id.neq.0)' });
      assert.ok(capturedOrFilters.length > 0);
      for (const expr of capturedOrFilters) {
        assert.equal(expr.includes('id.neq.0)'), false);
        assert.equal(expr, 'status.ilike.%Openid.neq.0%,data->>status.ilike.%Openid.neq.0%,data->>stage.ilike.%Openid.neq.0%');
      }
    });
  });
});
