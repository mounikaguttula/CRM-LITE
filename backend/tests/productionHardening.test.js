'use strict';
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');

process.env.JWT_SECRET = 'test_secret_key_for_production_hardening_suite_32';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ADMIN_ROLE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const READONLY_ROLE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_READONLY_A = '10000000-0000-4000-8000-000000000003';

let dbState;
let failNextUserInsert = false;

async function resetDb() {
  failNextUserInsert = false;
  const activeHash = await bcrypt.hash('CorrectPass123!', 4);
  dbState = {
    organization: [
      { id: ORG_A, organization_name: 'Org Alpha', organization_code: 'ALPHA', subscription_plan: 'enterprise', status: 'active' },
    ],
    roles: [
      { id: ADMIN_ROLE_ID, organization_id: ORG_A, role_name: 'Administrator' },
      { id: READONLY_ROLE_ID, organization_id: ORG_A, role_name: 'Read Only User' },
    ],
    users: [
      { id: '10000000-0000-4000-8000-000000000001', organization_id: ORG_A, first_name: 'Alice', last_name: 'Active', email: 'active@orga.test', password_hash: activeHash, role_id: ADMIN_ROLE_ID, status: 'active' },
      { id: '10000000-0000-4000-8000-000000000002', organization_id: ORG_A, first_name: 'Dave', last_name: 'Disabled', email: 'disabled@orga.test', password_hash: activeHash, role_id: ADMIN_ROLE_ID, status: 'disabled' },
      { id: '10000000-0000-4000-8000-000000000004', organization_id: ORG_A, first_name: 'Ivy', last_name: 'Invited', email: 'invited@orga.test', password_hash: null, role_id: ADMIN_ROLE_ID, status: 'invited' },
      { id: USER_READONLY_A, organization_id: ORG_A, first_name: 'Cara', last_name: 'Viewer', email: 'cara@orga.test', password_hash: activeHash, role_id: READONLY_ROLE_ID, status: 'active' },
    ],
    object_type_definitions: [
      { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', organization_id: ORG_A, api_name: 'form', display_name: 'Forms', is_system: true },
      { id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddde', organization_id: ORG_A, api_name: 'form_submission', display_name: 'Form Submissions', is_system: true },
    ],
    object_permissions: [
      { role_id: READONLY_ROLE_ID, object_type_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', can_create: false, can_read: true, can_update: false, can_delete: false, view_all: false, modify_all: false },
      { role_id: READONLY_ROLE_ID, object_type_id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddde', can_create: false, can_read: true, can_update: false, can_delete: false, view_all: false, modify_all: false },
    ],
    field_permissions: [],
    password_reset_tokens: [],
    organization_role_hierarchies: [],
  };
}

function createQueryBuilder(table) {
  const filters = [];
  let op = 'select';
  let insertPayload = null;
  let updatePayload = null;
  let upsertConflictCol = null;

  const matches = (row) => filters.every((f) => {
    if (f.type === 'eq') return row[f.col] === f.val;
    if (f.type === 'ilike') {
      const pattern = String(f.val).replace(/%/g, '').toLowerCase();
      return String(row[f.col] || '').toLowerCase().includes(pattern);
    }
    if (f.type === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
    if (f.type === 'gt') return new Date(row[f.col]).getTime() > new Date(f.val).getTime();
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

  const exec = () => {
    const rows = dbState[table] || [];
    if (op === 'insert') {
      if (table === 'users' && failNextUserInsert) {
        failNextUserInsert = false;
        return { data: null, error: { message: 'Simulated user insert constraint failure' } };
      }
      const inserted = (Array.isArray(insertPayload) ? insertPayload : [insertPayload]).map((r) => ({
        id: r.id || crypto.randomUUID(),
        ...r,
      }));
      dbState[table].push(...inserted);
      return { data: inserted.map(hydrate), error: null };
    }
    if (op === 'upsert') {
      const items = Array.isArray(insertPayload) ? insertPayload : [insertPayload];
      const out = [];
      for (const item of items) {
        const idx = upsertConflictCol ? rows.findIndex((r) => r[upsertConflictCol] === item[upsertConflictCol]) : -1;
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...item };
          out.push(hydrate(rows[idx]));
        } else {
          const rec = { ...item };
          rows.push(rec);
          out.push(hydrate(rec));
        }
      }
      return { data: out, error: null };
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
    return { data: rows.filter(matches).map(hydrate), error: null };
  };

  const builder = {
    select() { return builder; },
    insert(payload) { op = 'insert'; insertPayload = payload; return builder; },
    upsert(payload, opts = {}) { op = 'upsert'; insertPayload = payload; upsertConflictCol = opts.onConflict || null; return builder; },
    update(payload) { op = 'update'; updatePayload = payload; return builder; },
    delete() { op = 'delete'; return builder; },
    eq(col, val) { filters.push({ type: 'eq', col, val }); return builder; },
    ilike(col, val) { filters.push({ type: 'ilike', col, val }); return builder; },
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

const supabasePath = require.resolve('../config/supabase');
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: mockSupabase };

const auditPath = require.resolve('../services/auditService');
require.cache[auditPath] = {
  id: auditPath,
  filename: auditPath,
  loaded: true,
  exports: { startSession: async () => {}, logUserActivity: async () => {} },
};

const { getJwtSecret } = require('../utils/jwt');
const authService = require('../services/authService');
const authController = require('../controllers/authController');
const formController = require('../controllers/formController');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

describe('Production Hardening & Auth Hygiene Suite (P1)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  describe('1. JWT fail-fast & authService.login hardening', () => {
    it('getJwtSecret throws if JWT_SECRET is missing or shorter than 32 chars', () => {
      const orig = process.env.JWT_SECRET;
      try {
        delete process.env.JWT_SECRET;
        assert.throws(() => getJwtSecret(), /JWT_SECRET/);
        process.env.JWT_SECRET = 'short_secret';
        assert.throws(() => getJwtSecret(), /32 characters/);
      } finally {
        process.env.JWT_SECRET = orig;
      }
    });

    it('returns identical error message for unknown email and wrong password (prevents enumeration)', async () => {
      let errUnknown = null;
      let errWrongPass = null;
      try { await authService.login('missing@orga.test', 'Whatever123!'); } catch (e) { errUnknown = e; }
      try { await authService.login('active@orga.test', 'WrongPass999!'); } catch (e) { errWrongPass = e; }

      assert.equal(errUnknown?.statusCode, 401);
      assert.equal(errWrongPass?.statusCode, 401);
      assert.equal(errUnknown.message, 'Invalid email or password.');
      assert.equal(errWrongPass.message, errUnknown.message);
    });

    it('rejects disabled and invited users even with valid credentials or null password_hash', async () => {
      await assert.rejects(
        () => authService.login('disabled@orga.test', 'CorrectPass123!'),
        (e) => e.statusCode === 401 && /not active/i.test(e.message)
      );

      await assert.rejects(
        () => authService.login('invited@orga.test', 'Anything123!'),
        (e) => e.statusCode === 401 && e.message === 'Invalid email or password.'
      );
    });
  });

  describe('2. authController & authService.registerOrganization contract & rollback', () => {
    it('splits adminName into first_name/last_name and assigns Administrator role_id', async () => {
      const res = mockRes();
      await authController.registerOrganization({
        body: {
          orgName: 'NewCo Inc',
          adminEmail: 'founder@newco.test',
          adminPassword: 'Password123!',
          adminName: 'Jane Marie Doe',
        },
      }, res, (e) => { throw e; });

      assert.equal(res.statusCode, 201);
      const createdUser = dbState.users.find((u) => u.email === 'founder@newco.test');
      assert.ok(createdUser);
      assert.equal(createdUser.first_name, 'Jane');
      assert.equal(createdUser.last_name, 'Marie Doe');
      assert.ok(createdUser.role_id, 'role_id must not be null');
      assert.equal(res.body.data.user.role_id, createdUser.role_id);
    });

    it('rolls back created organization if admin user creation fails', async () => {
      failNextUserInsert = true;
      const initialOrgCount = dbState.organization.length;

      let err = null;
      await authController.registerOrganization({
        body: {
          orgName: 'OrphanCo',
          adminEmail: 'fail@orphanco.test',
          adminPassword: 'Password123!',
          adminName: 'Fail User',
        },
      }, mockRes(), (e) => { err = e; });

      assert.equal(err?.statusCode, 400);
      assert.equal(dbState.organization.length, initialOrgCount);
      assert.equal(dbState.organization.find((o) => o.organization_name === 'OrphanCo'), undefined);
    });
  });

  describe('3. emailService secret-log redaction', () => {
    it('sendPasswordResetEmail and sendAdminNewRequestNotification never log raw tokens or URLs', async () => {
      const emailSvcPath = require.resolve('../services/emailService');
      delete require.cache[emailSvcPath];
      const realEmailService = require('../services/emailService');
      const origSendEmail = realEmailService.sendEmail;
      const logs = [];
      const origLog = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      realEmailService.sendEmail = async () => ({ success: true });

      const resetToken = 'secret_reset_token_xyz_123';
      const actionToken = 'secret_action_token_abc_456';
      try {
        await realEmailService.sendPasswordResetEmail('user@orga.test', 'User', 'Org Alpha', resetToken);
        await realEmailService.sendAdminNewRequestNotification('admin@orga.test', 'Req', 'req@orga.test', 'Org Alpha', actionToken);
      } finally {
        console.log = origLog;
        realEmailService.sendEmail = origSendEmail;
      }

      const combined = logs.join('\n');
      assert.equal(combined.includes(resetToken), false);
      assert.equal(combined.includes(actionToken), false);
      assert.equal(combined.includes('resetToken='), false);
      assert.equal(combined.includes('token='), false);
      assert.equal(combined.includes('user@orga.test'), true);
      assert.equal(combined.includes('admin@orga.test'), true);
    });
  });

  describe('4. formController authorization for Read Only user', () => {
    const readOnlyUser = { id: USER_READONLY_A, organization_id: ORG_A, role: 'Read Only User', role_id: READONLY_ROLE_ID };

    it('rejects Read Only user with 403 on updateSubmissionAttendance, sendEmailRegistrants, uploadMedia, and deleteMedia', async () => {
      const r1 = mockRes();
      await formController.updateSubmissionAttendance({ params: { id: 'f1' }, body: { submission_ids: ['s1'], attendance_status: 'Attended' }, user: readOnlyUser }, r1, (e) => { throw e; });
      assert.equal(r1.statusCode, 403);

      const r2 = mockRes();
      await formController.sendEmailRegistrants({ params: { id: 'f1' }, body: { subject: 'Hi', body: 'Hello' }, user: readOnlyUser }, r2, (e) => { throw e; });
      assert.equal(r2.statusCode, 403);

      const r3 = mockRes();
      await formController.uploadMedia({ body: { file_data: 'aGVsbG8=' }, user: readOnlyUser }, r3, (e) => { throw e; });
      assert.equal(r3.statusCode, 403);

      const r4 = mockRes();
      await formController.deleteMedia({ body: { file_path: 'org/img.png' }, user: readOnlyUser }, r4, (e) => { throw e; });
      assert.equal(r4.statusCode, 403);
    });
  });

  describe('5. PostgreSQL persistence for forgot-password tokens & role hierarchy', () => {
    it('persists hashed reset tokens, survives simulated restart, revokes prior tokens, and blocks replay', async () => {
      const emailSvcPath = require.resolve('../services/emailService');
      const sentTokens = [];
      require.cache[emailSvcPath] = {
        id: emailSvcPath,
        filename: emailSvcPath,
        loaded: true,
        exports: {
          sendPasswordResetEmail: async (_to, _fn, _org, tok) => { sentTokens.push(tok); return { success: true }; },
        },
      };

      delete require.cache[require.resolve('../controllers/authController')];
      const freshAuthCtrl1 = require('../controllers/authController');

      await freshAuthCtrl1.forgotPassword({ body: { email: 'active@orga.test' }, ip: '127.0.0.1', headers: {} }, mockRes(), (e) => { throw e; });
      await freshAuthCtrl1.forgotPassword({ body: { email: 'active@orga.test' }, ip: '127.0.0.1', headers: {} }, mockRes(), (e) => { throw e; });

      assert.equal(sentTokens.length, 2);
      const activeUser = dbState.users.find((u) => u.email === 'active@orga.test');
      const crypto = require('crypto');
      const secondHash = crypto.createHash('sha256').update(require('jsonwebtoken').decode(sentTokens[1]).jti).digest('hex');
      assert.equal(activeUser.password_reset_token_hash, secondHash, 'second token hash must overwrite first token on public.users');
      assert.ok(activeUser.password_reset_expires_at, 'expiration timestamp must be persisted on public.users');

      // Simulate Render restart by clearing module cache
      delete require.cache[require.resolve('../controllers/authController')];
      const freshAuthCtrl2 = require('../controllers/authController');

      // First (revoked) token is rejected
      const r1 = mockRes();
      await freshAuthCtrl2.verifyResetToken({ body: { token: sentTokens[0] } }, r1, (e) => { throw e; });
      assert.equal(r1.statusCode, 401);

      // Second (active) token succeeds after simulated restart
      const r2 = mockRes();
      await freshAuthCtrl2.verifyResetToken({ body: { token: sentTokens[1] } }, r2, (e) => { throw e; });
      assert.equal(r2.statusCode, 200);
      assert.ok(r2.body.data.token);

      // Replay of second token is rejected
      const r3 = mockRes();
      await freshAuthCtrl2.verifyResetToken({ body: { token: sentTokens[1] } }, r3, (e) => { throw e; });
      assert.equal(r3.statusCode, 401);
    });

    it('persists role hierarchy in organization_role_hierarchies across simulated restart', async () => {
      delete require.cache[require.resolve('../services/roleService')];
      const roleService1 = require('../services/roleService');

      const adminUser = { id: '10000000-0000-4000-8000-000000000001', organization_id: ORG_A, role: 'Administrator' };
      const customHierarchy = [
        { id: ADMIN_ROLE_ID, name: 'Administrator', role_name: 'Administrator' },
        { id: READONLY_ROLE_ID, name: 'Read Only User', role_name: 'Read Only User' },
      ];

      const updateRes = await roleService1.updateRoleHierarchy(customHierarchy, ORG_A, adminUser);
      assert.equal(updateRes.success, true);
      const persistedReadOnly = dbState.roles.find((r) => r.id === READONLY_ROLE_ID);
      assert.equal(persistedReadOnly.parent_role_id, ADMIN_ROLE_ID);

      // Simulate Render restart by reloading roleService
      delete require.cache[require.resolve('../services/roleService')];
      const roleService2 = require('../services/roleService');
      const rolesAfterRestart = await roleService2.getRolesByOrganization(ORG_A);
      const readOnlyEntry = rolesAfterRestart.find((r) => r.id === READONLY_ROLE_ID);
      assert.equal(readOnlyEntry.hierarchy_level, 2);
    });
  });
});
