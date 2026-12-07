'use strict';
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret_key_for_security_regression_suite_32_chars';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const ADMIN_ROLE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EXEC_ROLE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const READONLY_ROLE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const USER_ADMIN_A = '10000000-0000-4000-8000-000000000001';
const USER_EXEC_A = '10000000-0000-4000-8000-000000000002';
const USER_READONLY_A = '10000000-0000-4000-8000-000000000003';
const USER_NOROLE_A = '10000000-0000-4000-8000-000000000004';
const USER_ADMIN_B = '20000000-0000-4000-8000-000000000001';

const OBJ_LEAD_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const REQ_ORG_A_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

// Shared mutable mock DB state reset before each test
let dbState;
let queryLog;
let simulateUsersDbError = false;

const FIELD_A_ID = 'f1111111-1111-4111-8111-111111111111';
const FIELD_B_ID = 'f2222222-2222-4222-8222-222222222222';
const FIELD_NULL_ORPHAN_ID = 'f3333333-3333-4333-8333-333333333333';
const FIELD_SYS_ID = 'f4444444-4444-4444-8444-444444444444';

function resetDbState() {
  queryLog = [];
  simulateUsersDbError = false;
  const nowIso = new Date().toISOString();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  dbState = {
    organization: [
      { id: ORG_A, organization_name: 'Org Alpha', organization_code: 'ALPHA', subscription_plan: 'enterprise' },
      { id: ORG_B, organization_name: 'Org Beta', organization_code: 'BETA', subscription_plan: 'enterprise' },
    ],
    roles: [
      { id: ADMIN_ROLE_ID, organization_id: ORG_A, role_name: 'Administrator' },
      { id: EXEC_ROLE_ID, organization_id: ORG_A, role_name: 'CRM Executive' },
      { id: READONLY_ROLE_ID, organization_id: ORG_A, role_name: 'Read Only User' },
      { id: ADMIN_ROLE_ID, organization_id: ORG_B, role_name: 'Administrator' },
    ],
    users: [
      { id: USER_ADMIN_A, organization_id: ORG_A, first_name: 'Alice', last_name: 'Admin', email: 'alice@orga.test', role_id: ADMIN_ROLE_ID, status: 'active' },
      { id: USER_EXEC_A, organization_id: ORG_A, first_name: 'Bob', last_name: 'Exec', email: 'bob@orga.test', role_id: EXEC_ROLE_ID, status: 'active' },
      { id: USER_READONLY_A, organization_id: ORG_A, first_name: 'Cara', last_name: 'Viewer', email: 'cara@orga.test', role_id: READONLY_ROLE_ID, status: 'active' },
      { id: USER_NOROLE_A, organization_id: ORG_A, first_name: 'Dan', last_name: 'NoRole', email: 'dan@orga.test', role_id: null, status: 'active' },
      { id: USER_ADMIN_B, organization_id: ORG_B, first_name: 'Eve', last_name: 'AdminB', email: 'eve@orgb.test', role_id: ADMIN_ROLE_ID, status: 'active' },
    ],
    object_type_definitions: [
      { id: OBJ_LEAD_ID, organization_id: ORG_A, api_name: 'lead', display_name: 'Leads', is_system: true },
    ],
    field_definitions: [
      { id: FIELD_A_ID, organization_id: ORG_A, object_type_id: OBJ_LEAD_ID, api_name: 'custom_a__c', display_name: 'Custom A', field_type: 'text', is_system: false },
      { id: FIELD_B_ID, organization_id: ORG_B, object_type_id: OBJ_LEAD_ID, api_name: 'custom_b__c', display_name: 'Custom B', field_type: 'text', is_system: false },
      { id: FIELD_NULL_ORPHAN_ID, organization_id: null, object_type_id: OBJ_LEAD_ID, api_name: 'orphan_null__c', display_name: 'Orphan Null', field_type: 'text', is_system: false },
      { id: FIELD_SYS_ID, organization_id: null, object_type_id: OBJ_LEAD_ID, api_name: 'email', display_name: 'Email', field_type: 'email', is_system: true },
    ],
    organization_field_overrides: [],
    object_permissions: [],
    field_permissions: [],
    password_reset_tokens: [],
    access_requests: [
      {
        id: REQ_ORG_A_ID,
        organization_id: ORG_A,
        organization_name: 'Org Alpha',
        first_name: 'New',
        last_name: 'Applicant',
        email: 'applicant@orga.test',
        password_hash: '$2a$10$hash',
        status: 'pending',
        action_token: 'valid_secret_action_token_123',
        action_token_issued_at: nowIso,
        action_token_expires_at: new Date(Date.now() + sevenDaysMs).toISOString(),
        created_at: nowIso,
      },
    ],
  };
}

function createQueryBuilder(table) {
  const filters = [];
  let op = 'select';
  let insertPayload = null;
  let updatePayload = null;

  const exec = () => {
    queryLog.push({ table, op, filters: [...filters], insertPayload, updatePayload });
    const rows = dbState[table] || [];

    if (table === 'users' && simulateUsersDbError) {
      return { data: null, error: { message: 'Simulated database failure' } };
    }

    const evalSimpleCond = (row, expr) => {
      const [col, cmp, val] = expr.split('.');
      if (cmp === 'eq') {
        if (val === 'true') return row[col] === true;
        if (val === 'false') return row[col] === false;
        return row[col] === val;
      }
      if (cmp === 'is' && val === 'null') return row[col] === null || row[col] === undefined;
      return false;
    };

    const matches = (row) => filters.every((f) => {
      if (f.type === 'eq') return row[f.col] === f.val;
      if (f.type === 'in') return f.vals.includes(row[f.col]);
      if (f.type === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
      if (f.type === 'gt') return new Date(row[f.col]).getTime() > new Date(f.val).getTime();
      if (f.type === 'or') {
        // Support top-level comma-separated clauses including and(...)
        const parts = [];
        let depth = 0, cur = '';
        for (const ch of f.expr) {
          if (ch === '(') depth++;
          else if (ch === ')') depth--;
          if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; }
          else cur += ch;
        }
        if (cur) parts.push(cur);
        return parts.some((part) => {
          if (part.startsWith('and(') && part.endsWith(')')) {
            return part.slice(4, -1).split(',').every((sub) => evalSimpleCond(row, sub));
          }
          return evalSimpleCond(row, part);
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

    if (op === 'insert') {
      const inserted = (Array.isArray(insertPayload) ? insertPayload : [insertPayload]).map((r) => ({ ...r }));
      dbState[table].push(...inserted);
      return { data: inserted.map(hydrate), error: null };
    }

    if (op === 'update') {
      const updated = [];
      for (let i = 0; i < rows.length; i++) {
        if (matches(rows[i])) {
          rows[i] = { ...rows[i], ...updatePayload };
          updated.push(hydrate(rows[i]));
        }
      }
      return { data: updated, error: null };
    }

    if (op === 'delete') {
      const deleted = [];
      dbState[table] = rows.filter((r) => {
        if (matches(r)) { deleted.push(hydrate(r)); return false; }
        return true;
      });
      return { data: deleted, error: null };
    }

    const matched = rows.filter(matches).map(hydrate);
    return { data: matched, error: null };
  };

  const builder = {
    select() { return builder; },
    insert(payload) { op = 'insert'; insertPayload = payload; return builder; },
    upsert(payload) { op = 'insert'; insertPayload = payload; return builder; },
    update(payload) { op = 'update'; updatePayload = payload; return builder; },
    delete() { op = 'delete'; return builder; },
    eq(col, val) { filters.push({ type: 'eq', col, val }); return builder; },
    in(col, vals) { filters.push({ type: 'in', col, vals }); return builder; },
    is(col, val) { filters.push({ type: 'is', col, val }); return builder; },
    gt(col, val) { filters.push({ type: 'gt', col, val }); return builder; },
    or(expr) { filters.push({ type: 'or', expr }); return builder; },
    order() { return builder; },
    limit() { return builder; },
    async maybeSingle() {
      const res = exec();
      return { data: (res.data && res.data[0]) || null, error: res.error };
    },
    async single() {
      const res = exec();
      if (!res.data || !res.data[0]) return { data: null, error: res.error || { message: 'Row not found' } };
      return { data: res.data[0], error: null };
    },
    then(resolve, reject) {
      return Promise.resolve(exec()).then(resolve, reject);
    },
  };
  return builder;
}

const mockSupabase = { from: (table) => createQueryBuilder(table) };
mockSupabase.supabaseAdmin = mockSupabase;

// Inject mocks into require.cache before loading target modules
const supabasePath = require.resolve('../config/supabase');
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: mockSupabase };

const emailPath = require.resolve('../services/emailService');
require.cache[emailPath] = {
  id: emailPath,
  filename: emailPath,
  loaded: true,
  exports: {
    sendPasswordResetEmail: async () => ({ success: true }),
    sendAccessRequestApprovedEmail: async () => ({ success: true }),
    sendAccessRequestRejectedEmail: async () => ({ success: true }),
  },
};

const auditPath = require.resolve('../services/auditService');
require.cache[auditPath] = {
  id: auditPath,
  filename: auditPath,
  loaded: true,
  exports: {
    startSession: async () => {},
    endSession: async () => {},
    updateLastActivity: async () => {},
    logSetupActivity: async () => {},
    logUserActivity: async () => {},
  },
};

const authController = require('../controllers/authController');
const metadataService = require('../services/metadataService');
const metadataController = require('../controllers/metadataController');
const accessRequestController = require('../controllers/accessRequestController');
const accessRequestService = require('../services/accessRequestService');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

describe('Security Remediation Regression Suite (F-08, F-01, F-02)', () => {
  beforeEach(() => {
    resetDbState();
  });

  // ── F-08: Password-Reset Privilege Escalation & Missing Role Handling ──────
  describe('F-08: Password-reset role resolution & missing-role protection', () => {
    const issueResetTokenFor = (email) => {
      const targetUser = dbState.users.find((u) => u.email === email);
      const jti = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(jti).digest('hex');
      targetUser.password_reset_token_hash = tokenHash;
      targetUser.password_reset_expires_at = new Date(Date.now() + 60000).toISOString();
      return jwt.sign({ email, type: 'password_reset', jti }, process.env.JWT_SECRET, { expiresIn: '15m' });
    };

    it('preserves Administrator role on password-reset verification', async () => {
      const token = issueResetTokenFor('alice@orga.test');
      const res = mockRes();
      await authController.verifyResetToken({ body: { token } }, res, (e) => { throw e; });

      assert.equal(res.statusCode, 200);
      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      assert.equal(decoded.role, 'Administrator');
      assert.equal(res.body.data.user.role, 'Administrator');
    });

    it('never elevates a normal user (CRM Executive) to Administrator on password reset', async () => {
      const token = issueResetTokenFor('bob@orga.test');
      const res = mockRes();
      await authController.verifyResetToken({ body: { token } }, res, (e) => { throw e; });

      assert.equal(res.statusCode, 200);
      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      assert.equal(decoded.role, 'CRM Executive');
      assert.equal(res.body.data.user.role, 'CRM Executive');

      // Verify resulting session is rejected by checkAdminPermission
      await assert.rejects(
        () => metadataService.checkAdminPermission(decoded),
        (err) => err.statusCode === 403
      );
    });

    it('never elevates a Read Only User to Administrator on password reset', async () => {
      const token = issueResetTokenFor('cara@orga.test');
      const res = mockRes();
      await authController.verifyResetToken({ body: { token } }, res, (e) => { throw e; });

      assert.equal(res.statusCode, 200);
      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      assert.equal(decoded.role, 'Read Only User');
      await assert.rejects(
        () => metadataService.checkAdminPermission(decoded),
        (err) => err.statusCode === 403
      );
    });

    it('denies admin and CRUD permissions when user has missing role (role_id: null)', async () => {
      const token = issueResetTokenFor('dan@orga.test');
      const res = mockRes();
      await authController.verifyResetToken({ body: { token } }, res, (e) => { throw e; });

      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      assert.equal(decoded.role, 'User');
      assert.equal(decoded.role_id, null);

      const perms = await metadataService.getPermissions(decoded);
      assert.equal(perms.lead.canCreate, false);
      assert.equal(perms.lead.canUpdate, false);
      assert.equal(perms.lead.canDelete, false);
      assert.equal(perms.lead.modifyAll, false);

      await assert.rejects(
        () => metadataService.checkPermission(decoded, 'custom_missing__c', 'create'),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => metadataService.checkAdminPermission(decoded),
        (err) => err.statusCode === 403
      );
    });

    it('rejects forged/stale JWT claiming Administrator if DB role is non-admin', async () => {
      const forgedUser = { id: USER_READONLY_A, email: 'cara@orga.test', role: 'Administrator', organization_id: ORG_A };
      await assert.rejects(
        () => metadataService.checkAdminPermission(forgedUser),
        (err) => err.statusCode === 403
      );
    });
  });

  // ── F-01: Metadata Cross-Tenant Access ─────────────────────────────────────
  describe('F-01: Metadata organization-scope enforcement', () => {
    it('allows same-organization metadata access for Org A user', async () => {
      const req = {
        params: { organizationId: ORG_A },
        user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', role_id: ADMIN_ROLE_ID },
      };
      const res = mockRes();
      await metadataController.getObjectDefinitions(req, res, (e) => { throw e; });

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data));
      assert.equal(res.body.data[0].organization_id, ORG_A);
    });

    it('rejects cross-organization metadata reads and writes with 403', async () => {
      const crossTenantUser = { id: USER_ADMIN_B, organization_id: ORG_B, role: 'Administrator', role_id: ADMIN_ROLE_ID };

      // 1. Read objects of Org A as Org B Admin
      let nextErr = null;
      await metadataController.getObjectDefinitions(
        { params: { organizationId: ORG_A }, user: crossTenantUser },
        mockRes(),
        (e) => { nextErr = e; }
      );
      assert.equal(nextErr?.statusCode, 403);

      // 2. Create object in Org A as Org B Admin
      const createObjRes = mockRes();
      await metadataController.createObjectDefinition(
        { params: { organizationId: ORG_A }, body: { label: 'Injected' }, user: crossTenantUser },
        createObjRes,
        (e) => { throw e; }
      );
      assert.equal(createObjRes.statusCode, 403);
      assert.equal(dbState.object_type_definitions.length, 1);

      // 3. Create field in Org A as Org B Admin
      const createFieldRes = mockRes();
      await metadataController.createObjectField(
        { params: { organizationId: ORG_A, objectType: 'lead' }, body: { label: 'X' }, user: crossTenantUser },
        createFieldRes,
        (e) => { throw e; }
      );
      assert.equal(createFieldRes.statusCode, 403);

      // 4. Delete object in Org A as Org B Admin
      const delObjRes = mockRes();
      await metadataController.deleteObjectDefinition(
        { params: { organizationId: ORG_A, objectType: 'lead' }, user: crossTenantUser },
        delObjRes,
        (e) => { throw e; }
      );
      assert.equal(delObjRes.statusCode, 403);
      assert.equal(dbState.object_type_definitions.length, 1);
    });
  });

  // ── F-02: Access-Request Authorization & Cross-Tenant Access ───────────────
  describe('F-02: Access-request admin authorization & tenant scoping', () => {
    it('allows Org A Administrator to approve Org A access request and assigns user to Org A', async () => {
      const req = {
        params: { id: REQ_ORG_A_ID },
        user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', role_id: ADMIN_ROLE_ID },
      };
      const res = mockRes();
      await accessRequestController.approveAccessRequest(req, res, (e) => { throw e; });

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.status, 'approved');
      assert.equal(res.body.data.approved_by, USER_ADMIN_A);

      // Verify newly created user is strictly in ORG_A
      const createdUser = dbState.users.find((u) => u.email === 'applicant@orga.test');
      assert.ok(createdUser);
      assert.equal(createdUser.organization_id, ORG_A);
      assert.equal(createdUser.status, 'active');
    });

    it('rejects non-admin (CRM Executive & Read Only User) approval/listing/rejection with 403', async () => {
      for (const nonAdmin of [
        { id: USER_EXEC_A, organization_id: ORG_A, role: 'CRM Executive', role_id: EXEC_ROLE_ID },
        { id: USER_READONLY_A, organization_id: ORG_A, role: 'Read Only User', role_id: READONLY_ROLE_ID },
      ]) {
        let listErr = null;
        await accessRequestController.getAccessRequests({ user: nonAdmin, query: {} }, mockRes(), (e) => { listErr = e; });
        assert.equal(listErr?.statusCode, 403);

        let approveErr = null;
        await accessRequestController.approveAccessRequest({ params: { id: REQ_ORG_A_ID }, user: nonAdmin }, mockRes(), (e) => { approveErr = e; });
        assert.equal(approveErr?.statusCode, 403);

        let rejectErr = null;
        await accessRequestController.rejectAccessRequest({ params: { id: REQ_ORG_A_ID }, body: {}, user: nonAdmin }, mockRes(), (e) => { rejectErr = e; });
        assert.equal(rejectErr?.statusCode, 403);
      }

      // Ensure request stayed pending and no user was created
      assert.equal(dbState.access_requests[0].status, 'pending');
      assert.equal(dbState.users.find((u) => u.email === 'applicant@orga.test'), undefined);
    });

    it('rejects cross-organization access-request approval & rejection by Org B Admin', async () => {
      const orgBAdmin = { id: USER_ADMIN_B, organization_id: ORG_B, role: 'Administrator', role_id: ADMIN_ROLE_ID };

      let approveErr = null;
      await accessRequestController.approveAccessRequest({ params: { id: REQ_ORG_A_ID }, user: orgBAdmin }, mockRes(), (e) => { approveErr = e; });
      assert.equal(approveErr?.statusCode, 404);

      let rejectErr = null;
      await accessRequestController.rejectAccessRequest({ params: { id: REQ_ORG_A_ID }, body: {}, user: orgBAdmin }, mockRes(), (e) => { rejectErr = e; });
      assert.equal(rejectErr?.statusCode, 404);

      // Verify Org A request is untouched and no user created in Org A or Org B
      assert.equal(dbState.access_requests[0].status, 'pending');
      assert.equal(dbState.users.find((u) => u.email === 'applicant@orga.test'), undefined);
    });

    it('preserves email action-token approval without simulating an administrator identity', async () => {
      const result = await accessRequestService.handleActionToken('valid_secret_action_token_123', 'approve');
      assert.equal(result.status, 'approved');
      assert.equal(result.approved_by, 'EMAIL_ACTION_LINK');

      const createdUser = dbState.users.find((u) => u.email === 'applicant@orga.test');
      assert.ok(createdUser);
      assert.equal(createdUser.organization_id, ORG_A);
    });

    it('preserves email action-token rejection without simulating an administrator identity', async () => {
      const result = await accessRequestService.handleActionToken('valid_secret_action_token_123', 'reject');
      assert.equal(result.status, 'rejected');
      assert.equal(dbState.users.find((u) => u.email === 'applicant@orga.test'), undefined);
    });

    it('rejects expired action token (and exact expiration boundary) without mutating request', async () => {
      const issuedMs = Date.parse(dbState.access_requests[0].action_token_issued_at);
      const exactExpiryMs = issuedMs + 7 * 24 * 60 * 60 * 1000;

      // Exact boundary: current time === expiration time -> expired
      await assert.rejects(
        () => accessRequestService.handleActionToken('valid_secret_action_token_123', 'approve', exactExpiryMs),
        (err) => err.statusCode === 401 && err.code === 'ACTION_TOKEN_EXPIRED'
      );

      // 1ms before expiration -> still valid
      const okRes = await accessRequestService.handleActionToken('valid_secret_action_token_123', 'approve', exactExpiryMs - 1);
      assert.equal(okRes.status, 'approved');
    });

    it('rejects invalid token, invalid action, and preserves alreadyProcessed on replay/concurrent attempts', async () => {
      await assert.rejects(
        () => accessRequestService.handleActionToken('valid_secret_action_token_123', 'escalate'),
        (err) => err.statusCode === 400
      );
      await assert.rejects(
        () => accessRequestService.handleActionToken('nonexistent_token', 'approve'),
        (err) => err.statusCode === 404
      );

      const first = await accessRequestService.handleActionToken('valid_secret_action_token_123', 'approve');
      assert.equal(first.status, 'approved');
      const replay = await accessRequestService.handleActionToken('valid_secret_action_token_123', 'approve');
      assert.equal(replay.alreadyProcessed, true);
      assert.equal(dbState.users.filter((u) => u.email === 'applicant@orga.test').length, 1);
    });
  });

  // ── F-08 Extended: Fail-Closed DB Role Resolution ──────────────────────────
  describe('F-08 Extended: Fail-closed DB role resolution', () => {
    it('denies deleted DB user even with JWT role Administrator', async () => {
      const deletedUser = { id: '99999999-9999-4999-8999-999999999999', email: 'ghost@orga.test', role: 'Administrator', organization_id: ORG_A };
      await assert.rejects(() => metadataService.checkAdminPermission(deletedUser), (e) => e.statusCode === 403);
      await assert.rejects(() => metadataService.checkPermission(deletedUser, 'lead', 'read'), (e) => e.statusCode === 403);
      const scope = await metadataService.resolveDashboardScope(deletedUser);
      assert.equal(scope.canViewGroup, false);
    });

    it('denies DB user with role_id: null or missing role relationship even if JWT says Administrator', async () => {
      const staleAdminJwt = { id: USER_NOROLE_A, email: 'dan@orga.test', role: 'Administrator', organization_id: ORG_A };
      await assert.rejects(() => metadataService.checkAdminPermission(staleAdminJwt), (e) => e.statusCode === 403);
      const perms = await metadataService.getPermissions(staleAdminJwt);
      assert.equal(perms.role, 'User');
      assert.equal(perms.lead.canCreate, false);
    });

    it('fails closed when database lookup returns an error', async () => {
      simulateUsersDbError = true;
      const adminJwt = { id: USER_ADMIN_A, email: 'alice@orga.test', role: 'Administrator', organization_id: ORG_A };
      await assert.rejects(() => metadataService.checkAdminPermission(adminJwt), (e) => e.statusCode === 403);
      await assert.rejects(() => metadataService.checkPermission(adminJwt, 'lead', 'read'), (e) => e.statusCode === 403);
      const scope = await metadataService.resolveDashboardScope(adminJwt);
      assert.equal(scope.canViewGroup, false);
    });

    it('allows DB-backed Administrator and denies non-UUID arbitrary identities', async () => {
      const adminJwt = { id: USER_ADMIN_A, email: 'alice@orga.test', role: 'Administrator', organization_id: ORG_A };
      await metadataService.checkAdminPermission(adminJwt);

      const nonUuid = { id: 'arbitrary-non-uuid', role: 'Administrator', organization_id: ORG_A };
      await assert.rejects(() => metadataService.checkAdminPermission(nonUuid), (e) => e.statusCode === 403);
    });
  });

  // ── F-01 Extended: Org-Scoped Field Lookup & Mutation ──────────────────────
  describe('F-01 Extended: Org-scoped updateField & deleteField', () => {
    it('prevents Org A from updating or deleting Org B field or orphaned null-org field', async () => {
      const orgAAdmin = { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', role_id: ADMIN_ROLE_ID };

      // Org A attempting to update Org B field -> 404 (no cross-org existence leak)
      await assert.rejects(
        () => metadataService.updateField('lead', FIELD_B_ID, { display_name: 'Hacked' }, ORG_A, orgAAdmin),
        (e) => e.statusCode === 404
      );
      assert.equal(dbState.field_definitions.find((f) => f.id === FIELD_B_ID).display_name, 'Custom B');

      // Org A attempting to delete Org B field -> 404
      await assert.rejects(
        () => metadataService.deleteField('lead', FIELD_B_ID, ORG_A),
        (e) => e.statusCode === 404
      );
      assert.ok(dbState.field_definitions.find((f) => f.id === FIELD_B_ID));

      // Org A attempting to update or delete orphaned field (organization_id: null, is_system: false) -> 404
      await assert.rejects(
        () => metadataService.updateField('lead', FIELD_NULL_ORPHAN_ID, { display_name: 'Hacked' }, ORG_A, orgAAdmin),
        (e) => e.statusCode === 404
      );
      await assert.rejects(
        () => metadataService.deleteField('lead', FIELD_NULL_ORPHAN_ID, ORG_A),
        (e) => e.statusCode === 404
      );
    });

    it('allows same-organization field update, same-org deletion, system-field override, and controller preserves 404/403', async () => {
      const orgAAdmin = { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', role_id: ADMIN_ROLE_ID };

      // Same-org custom field update
      const updated = await metadataService.updateField('lead', FIELD_A_ID, { display_name: 'Updated Custom A' }, ORG_A, orgAAdmin);
      assert.equal(updated.label, 'Updated Custom A');

      // Legitimate system field override
      const sysOverride = await metadataService.updateField('lead', FIELD_SYS_ID, { display_name: 'Work Email' }, ORG_A, orgAAdmin);
      assert.equal(sysOverride.is_system, true);
      assert.equal(sysOverride.has_override, true);

      // Same-org custom field deletion
      const delRes = await metadataService.deleteField('lead', FIELD_A_ID, ORG_A);
      assert.equal(delRes.success, true);
      assert.equal(dbState.field_definitions.find((f) => f.id === FIELD_A_ID), undefined);

      // Controller preserves 404 status code on missing/cross-org field delete
      const ctrlRes = mockRes();
      await metadataController.deleteObjectField(
        { params: { organizationId: ORG_A, objectType: 'lead', fieldId: FIELD_B_ID }, user: orgAAdmin },
        ctrlRes,
        (e) => { throw e; }
      );
      assert.equal(ctrlRes.statusCode, 404);
    });
  });
});
