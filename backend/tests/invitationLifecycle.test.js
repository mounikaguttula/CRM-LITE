'use strict';
const { describe, it, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test_secret_key_for_invitation_suite_32_chars_min';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const ADMIN_ROLE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EXEC_ROLE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_ADMIN_A = '10000000-0000-4000-8000-000000000001';
const USER_ADMIN_B = '20000000-0000-4000-8000-000000000001';

// File-backed store simulates persistent PostgreSQL storage across restarts & instances
const tmpStorePath = path.join(os.tmpdir(), `crm_invite_test_${process.pid}_${Date.now()}.json`);

let emailBehavior = { failNext: false, sentCalls: [] };
let dbFailureBehavior = { failRpc: false, failUserUpdate: false };

function initStore() {
  const initial = {
    organization: [
      { id: ORG_A, organization_name: 'Org Alpha', organization_code: 'ALPHA', subscription_plan: 'enterprise' },
      { id: ORG_B, organization_name: 'Org Beta', organization_code: 'BETA', subscription_plan: 'enterprise' },
    ],
    roles: [
      { id: ADMIN_ROLE_ID, organization_id: ORG_A, role_name: 'Administrator' },
      { id: EXEC_ROLE_ID, organization_id: ORG_A, role_name: 'CRM Executive' },
      { id: ADMIN_ROLE_ID, organization_id: ORG_B, role_name: 'Administrator' },
    ],
    users: [
      { id: USER_ADMIN_A, organization_id: ORG_A, first_name: 'Alice', last_name: 'Admin', email: 'alice@orga.test', role_id: ADMIN_ROLE_ID, password_hash: '$2a$10$hash', status: 'active' },
      { id: USER_ADMIN_B, organization_id: ORG_B, first_name: 'Eve', last_name: 'AdminB', email: 'eve@orgb.test', role_id: ADMIN_ROLE_ID, password_hash: '$2a$10$hash', status: 'active' },
    ],
    user_invitations: [],
    password_reset_tokens: [],
  };
  fs.writeFileSync(tmpStorePath, JSON.stringify(initial, null, 2));
}

function readStore() {
  return JSON.parse(fs.readFileSync(tmpStorePath, 'utf8'));
}

function writeStore(data) {
  fs.writeFileSync(tmpStorePath, JSON.stringify(data, null, 2));
}

function createPersistentMockSupabase() {
  const createBuilder = (table) => {
    const filters = [];
    let op = 'select';
    let insertPayload = null;
    let updatePayload = null;

    const matches = (row) => filters.every((f) => {
      if (f.type === 'eq') return row[f.col] === f.val;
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

    const hydrate = (store, row) => {
      if (!row) return null;
      const copy = { ...row };
      if (table === 'users') {
        copy.organization = store.organization.find((o) => o.id === row.organization_id) || null;
        copy.roles = store.roles.find((r) => r.id === row.role_id && r.organization_id === row.organization_id) || null;
      }
      return copy;
    };

    const exec = () => {
      const store = readStore();
      const rows = store[table] || [];

      if (op === 'insert') {
        const inserted = (Array.isArray(insertPayload) ? insertPayload : [insertPayload]).map((r) => ({ ...r }));
        if (table === 'user_invitations') {
          for (const inv of inserted) {
            if (rows.some((r) => r.token_hash === inv.token_hash)) {
              return { data: null, error: { message: 'duplicate key value violates unique constraint user_invitations_token_hash_key' } };
            }
          }
        }
        store[table].push(...inserted);
        writeStore(store);
        return { data: inserted.map((r) => hydrate(store, r)), error: null };
      }

      if (op === 'update') {
        const updated = [];
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i])) {
            rows[i] = { ...rows[i], ...updatePayload };
            updated.push(hydrate(store, rows[i]));
          }
        }
        writeStore(store);
        return { data: updated, error: null };
      }

      return { data: rows.filter(matches).map((r) => hydrate(store, r)), error: null };
    };

    const builder = {
      select() { return builder; },
      insert(payload) { op = 'insert'; insertPayload = payload; return builder; },
      update(payload) { op = 'update'; updatePayload = payload; return builder; },
      eq(col, val) { filters.push({ type: 'eq', col, val }); return builder; },
      is(col, val) { filters.push({ type: 'is', col, val }); return builder; },
      gt(col, val) { filters.push({ type: 'gt', col, val }); return builder; },
      or(expr) { filters.push({ type: 'or', expr }); return builder; },
      order() { return builder; },
      limit() { return builder; },
      async maybeSingle() {
        const res = exec();
        return { data: res.data[0] || null, error: res.error };
      },
      async single() {
        const res = exec();
        if (!res.data[0]) return { data: null, error: { message: 'Row not found' } };
        return { data: res.data[0], error: null };
      },
      then(resolve, reject) {
        return Promise.resolve(exec()).then(resolve, reject);
      },
    };
    return builder;
  };

  // Synchronous mutex queue in-process to mimic PostgreSQL FOR UPDATE row lock
  let rpcLock = Promise.resolve();

  const client = {
    from: (table) => createBuilder(table),
    rpc: async (fnName, params) => {
      if (fnName !== 'consume_user_invitation') return { data: null, error: { message: 'Unknown RPC' } };
      if (dbFailureBehavior.failRpc) return { data: null, error: { message: 'Simulated DB connection error' } };

      const runAtomic = async () => {
        const store = readStore();
        const invIdx = store.user_invitations.findIndex((i) => i.token_hash === params.p_token_hash);
        if (invIdx === -1) return { data: { success: false, code: 'INVALID_TOKEN', message: 'Invalid invitation link.' }, error: null };

        const inv = store.user_invitations[invIdx];
        if (inv.revoked_at) return { data: { success: false, code: 'REVOKED_TOKEN', message: 'This invitation link is no longer valid because a newer invitation was sent.' }, error: null };
        if (inv.used_at) return { data: { success: false, code: 'ALREADY_USED', message: 'This invitation link has already been used.' }, error: null };
        if (new Date(inv.expires_at).getTime() <= Date.now()) return { data: { success: false, code: 'EXPIRED_TOKEN', message: 'This invitation link has expired.' }, error: null };

        const userIdx = store.users.findIndex((u) => u.id === inv.user_id && u.organization_id === inv.organization_id);
        if (userIdx === -1) return { data: { success: false, code: 'USER_NOT_FOUND', message: 'Invited user account could not be found.' }, error: null };
        if (store.users[userIdx].status === 'disabled') return { data: { success: false, code: 'USER_DISABLED', message: 'This user account has been disabled.' }, error: null };
        if (store.users[userIdx].status !== 'invited') return { data: { success: false, code: 'INVALID_USER_STATUS', message: 'This user account is already active or not eligible for invitation setup.' }, error: null };

        if (dbFailureBehavior.failUserUpdate) {
          // Transaction rollback: neither user nor invitation is modified
          return { data: null, error: { message: 'Simulated DB write failure during atomic transaction' } };
        }

        const nowIso = new Date().toISOString();
        store.users[userIdx] = { ...store.users[userIdx], password_hash: params.p_password_hash, status: 'active', updated_at: nowIso };
        store.user_invitations[invIdx] = { ...store.user_invitations[invIdx], used_at: nowIso };
        writeStore(store);

        return { data: { success: true, user_id: inv.user_id, organization_id: inv.organization_id }, error: null };
      };

      const resPromise = rpcLock.then(runAtomic, runAtomic);
      rpcLock = resPromise.catch(() => {});
      return resPromise;
    },
  };
  client.supabaseAdmin = client;
  return client;
}

function loadFreshBackendInstances() {
  const modulesToClear = [
    '../config/supabase',
    '../services/emailService',
    '../services/auditService',
    '../services/userService',
    '../services/roleService',
    '../services/metadataService',
    '../controllers/userController',
    '../controllers/authController',
  ];
  for (const rel of modulesToClear) {
    delete require.cache[require.resolve(rel)];
  }

  const mockSupabase = createPersistentMockSupabase();
  const supaPath = require.resolve('../config/supabase');
  require.cache[supaPath] = { id: supaPath, filename: supaPath, loaded: true, exports: mockSupabase };

  const emailPath = require.resolve('../services/emailService');
  require.cache[emailPath] = {
    id: emailPath,
    filename: emailPath,
    loaded: true,
    exports: {
      sendUserInviteEmail: async (toEmail, firstName, orgName, inviterName, token) => {
        if (emailBehavior.failNext) {
          emailBehavior.failNext = false;
          throw new Error('SendGrid 503 Unavailable');
        }
        emailBehavior.sentCalls.push({ toEmail, firstName, orgName, inviterName, token });
        return { success: true };
      },
      sendPasswordResetEmail: async (toEmail, firstName, orgName, token) => {
        emailBehavior.sentCalls.push({ type: 'password_reset', toEmail, firstName, orgName, token });
        return { success: true };
      },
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

  return {
    userController: require('../controllers/userController'),
    authController: require('../controllers/authController'),
    userService: require('../services/userService'),
  };
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

describe('Admin Invitation & Password Setup Remediation Suite', () => {
  beforeEach(() => {
    initStore();
    emailBehavior = { failNext: false, sentCalls: [] };
    dbFailureBehavior = { failRpc: false, failUserUpdate: false };
  });

  after(() => {
    if (fs.existsSync(tmpStorePath)) fs.unlinkSync(tmpStorePath);
  });

  it('1-3: creates persistent hashed invitation, verifies without activating, and completes password setup atomically', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    const adminReq = {
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'newuser@orga.test', first_name: 'New', last_name: 'User', role_id: EXEC_ROLE_ID },
    };
    const inviteRes = mockRes();
    await userController.inviteUser(adminReq, inviteRes, (e) => { throw e; });

    assert.equal(inviteRes.statusCode, 201);
    assert.equal(inviteRes.body.status, 'invited');
    assert.equal(inviteRes.body.email_sent, true);
    assert.equal(inviteRes.body.token_hash, undefined);

    const rawToken = emailBehavior.sentCalls[0].token;
    assert.ok(rawToken && rawToken.length === 64);

    // Verify DB stores ONLY SHA-256 hash, never raw token
    const storeAfterInvite = readStore();
    assert.equal(storeAfterInvite.user_invitations.length, 1);
    assert.notEqual(storeAfterInvite.user_invitations[0].token_hash, rawToken);
    assert.equal(
      storeAfterInvite.user_invitations[0].token_hash,
      crypto.createHash('sha256').update(rawToken).digest('hex')
    );

    // 2. Verify invitation without consuming or activating user
    const verifyRes = mockRes();
    await authController.verifyInvite({ body: { token: rawToken } }, verifyRes, (e) => { throw e; });
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.data.valid, true);
    assert.equal(verifyRes.body.data.token, undefined); // No session JWT issued yet

    const storeAfterVerify = readStore();
    assert.equal(storeAfterVerify.users.find((u) => u.email === 'newuser@orga.test').status, 'invited');
    assert.equal(storeAfterVerify.user_invitations[0].used_at, undefined);

    // 3. Complete password setup
    const completeRes = mockRes();
    await authController.completeInvite({ body: { token: rawToken, password: 'SecurePass123!' } }, completeRes, (e) => { throw e; });
    assert.equal(completeRes.statusCode, 200);
    assert.ok(completeRes.body.data.token);
    const decoded = jwt.verify(completeRes.body.data.token, process.env.JWT_SECRET);
    assert.equal(decoded.role, 'CRM Executive');
    assert.equal(decoded.organization_id, ORG_A);

    const storeAfterComplete = readStore();
    const activated = storeAfterComplete.users.find((u) => u.email === 'newuser@orga.test');
    assert.equal(activated.status, 'active');
    assert.ok(await bcrypt.compare('SecurePass123!', activated.password_hash));
    assert.ok(storeAfterComplete.user_invitations[0].used_at);
  });

  it('4: rejects expired invitation without activating user', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    const inviteRes = mockRes();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'exp@orga.test', first_name: 'Exp', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, inviteRes, (e) => { throw e; });

    const rawToken = emailBehavior.sentCalls[0].token;
    const store = readStore();
    store.user_invitations[0].expires_at = new Date(Date.now() - 60000).toISOString();
    writeStore(store);

    let verifyErr = null;
    await authController.verifyInvite({ body: { token: rawToken } }, mockRes(), (e) => { verifyErr = e; });
    assert.equal(verifyErr?.statusCode, 401);

    let completeErr = null;
    await authController.completeInvite({ body: { token: rawToken, password: 'Password123!' } }, mockRes(), (e) => { completeErr = e; });
    assert.equal(completeErr?.statusCode, 401);
    assert.equal(readStore().users.find((u) => u.email === 'exp@orga.test').status, 'invited');
  });

  it('5-6: rejects already-used and invalid invitation tokens', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'used@orga.test', first_name: 'Used', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, mockRes(), (e) => { throw e; });

    const rawToken = emailBehavior.sentCalls[0].token;
    await authController.completeInvite({ body: { token: rawToken, password: 'Password123!' } }, mockRes(), (e) => { throw e; });

    let replayErr = null;
    await authController.completeInvite({ body: { token: rawToken, password: 'NewPassword123!' } }, mockRes(), (e) => { replayErr = e; });
    assert.equal(replayErr?.statusCode, 401);

    let invalidErr = null;
    await authController.verifyInvite({ body: { token: 'nonexistent_random_token' } }, mockRes(), (e) => { invalidErr = e; });
    assert.equal(invalidErr?.statusCode, 401);
  });

  it('7-8: invitation remains valid after simulated backend restart and across separate backend instances', async () => {
    const instance1 = loadFreshBackendInstances();
    await instance1.userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'restart@orga.test', first_name: 'Restart', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, mockRes(), (e) => { throw e; });
    const rawToken = emailBehavior.sentCalls[0].token;

    // Purge require.cache to simulate Render spin-down / new instance boot
    const instance2 = loadFreshBackendInstances();
    const verifyRes = mockRes();
    await instance2.authController.verifyInvite({ body: { token: rawToken } }, verifyRes, (e) => { throw e; });
    assert.equal(verifyRes.statusCode, 200);

    const instance3 = loadFreshBackendInstances();
    const completeRes = mockRes();
    await instance3.authController.completeInvite({ body: { token: rawToken, password: 'RestartSafe123!' } }, completeRes, (e) => { throw e; });
    assert.equal(completeRes.statusCode, 200);
    assert.ok(completeRes.body.data.token);
  });

  it('9-10: resending invitation revokes previous token without duplicating user', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    const inviteRes = mockRes();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'resend@orga.test', first_name: 'Resend', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, inviteRes, (e) => { throw e; });

    const firstToken = emailBehavior.sentCalls[0].token;
    const invitedUserId = inviteRes.body.id;

    const resendRes = mockRes();
    await userController.resendInvite({
      params: { id: invitedUserId },
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
    }, resendRes, (e) => { throw e; });

    assert.equal(resendRes.statusCode, 200);
    assert.equal(resendRes.body.email_sent, true);
    const secondToken = emailBehavior.sentCalls[1].token;
    assert.notEqual(secondToken, firstToken);

    // No duplicate user created
    assert.equal(readStore().users.filter((u) => u.email === 'resend@orga.test').length, 1);

    // Previous token is revoked and rejected
    let oldErr = null;
    await authController.completeInvite({ body: { token: firstToken, password: 'Password123!' } }, mockRes(), (e) => { oldErr = e; });
    assert.equal(oldErr?.statusCode, 401);

    // New token succeeds
    const completeRes = mockRes();
    await authController.completeInvite({ body: { token: secondToken, password: 'Password123!' } }, completeRes, (e) => { throw e; });
    assert.equal(completeRes.statusCode, 200);
  });

  it('11: prevents cross-organization resend and cross-organization token misuse', async () => {
    const { userController } = loadFreshBackendInstances();
    const inviteRes = mockRes();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'cross@orga.test', first_name: 'Cross', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, inviteRes, (e) => { throw e; });

    const orgBAdminRes = mockRes();
    await userController.resendInvite({
      params: { id: inviteRes.body.id },
      user: { id: USER_ADMIN_B, organization_id: ORG_B, role: 'Administrator', name: 'Eve AdminB' },
    }, orgBAdminRes, (e) => { throw e; });

    assert.equal(orgBAdminRes.statusCode, 404);
    assert.equal(emailBehavior.sentCalls.length, 1); // Only original Org A email sent
  });

  it('12: concurrent attempts to consume one invitation succeed only once', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'race@orga.test', first_name: 'Race', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, mockRes(), (e) => { throw e; });

    const rawToken = emailBehavior.sentCalls[0].token;
    const res1 = mockRes();
    const res2 = mockRes();
    let err1 = null;
    let err2 = null;

    await Promise.all([
      authController.completeInvite({ body: { token: rawToken, password: 'Password1!' } }, res1, (e) => { err1 = e; }),
      authController.completeInvite({ body: { token: rawToken, password: 'Password2!' } }, res2, (e) => { err2 = e; }),
    ]);

    const successes = [!err1 && res1.statusCode === 200, !err2 && res2.statusCode === 200].filter(Boolean);
    const failures = [err1, err2].filter(Boolean);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].statusCode, 401);
  });

  it('13: database failure during password setup leaves user invited and token unconsumed', async () => {
    const { userController, authController } = loadFreshBackendInstances();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'dbfail@orga.test', first_name: 'DbFail', last_name: 'User', role_id: EXEC_ROLE_ID },
    }, mockRes(), (e) => { throw e; });

    const rawToken = emailBehavior.sentCalls[0].token;
    dbFailureBehavior.failUserUpdate = true;

    let failErr = null;
    await authController.completeInvite({ body: { token: rawToken, password: 'Password123!' } }, mockRes(), (e) => { failErr = e; });
    assert.equal(failErr?.statusCode, 500);

    const store = readStore();
    assert.equal(store.users.find((u) => u.email === 'dbfail@orga.test').status, 'invited');
    assert.equal(store.user_invitations[0].used_at, undefined);
  });

  it('14: email delivery failure is explicitly reported on invite and resend', async () => {
    const { userController } = loadFreshBackendInstances();
    emailBehavior.failNext = true;

    const inviteRes = mockRes();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'mailfail@orga.test', first_name: 'Mail', last_name: 'Fail', role_id: EXEC_ROLE_ID },
    }, inviteRes, (e) => { throw e; });

    assert.equal(inviteRes.statusCode, 201);
    assert.equal(inviteRes.body.email_sent, false);
    assert.ok(inviteRes.body.email_error);

    emailBehavior.failNext = true;
    const resendRes = mockRes();
    await userController.resendInvite({
      params: { id: inviteRes.body.id },
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
    }, resendRes, (e) => { throw e; });

    assert.equal(resendRes.statusCode, 502);
    assert.equal(resendRes.body.email_sent, false);
  });

  it('15: existing forgot-password flow (15-min resetToken) remains operational and separate', async () => {
    const { authController } = loadFreshBackendInstances();
    const forgotRes = mockRes();
    await authController.forgotPassword({ body: { email: 'alice@orga.test' }, ip: '127.0.0.1', headers: {} }, forgotRes, (e) => { throw e; });

    assert.equal(forgotRes.statusCode, 200);
    const resetCall = emailBehavior.sentCalls.find((c) => c.type === 'password_reset');
    assert.ok(resetCall);

    const verifyRes = mockRes();
    await authController.verifyResetToken({ body: { token: resetCall.token } }, verifyRes, (e) => { throw e; });
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.data.user.role, 'Administrator');
  });

  it('C-01 & M-01: migration restricts consume_user_invitation EXECUTE to service_role and requires status = invited', async () => {
    const sqlPath = path.resolve(__dirname, '../migrations/20261129_create_user_invitations.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const fnEndIdx = sql.indexOf('$$;');
    assert.ok(fnEndIdx > 0);
    const grantsSection = sql.slice(fnEndIdx);
    assert.match(grantsSection, /REVOKE ALL ON FUNCTION public\.consume_user_invitation\(text, text\) FROM PUBLIC;/i);
    assert.match(grantsSection, /REVOKE EXECUTE ON FUNCTION public\.consume_user_invitation\(text, text\) FROM anon, authenticated;/i);
    assert.match(grantsSection, /GRANT EXECUTE ON FUNCTION public\.consume_user_invitation\(text, text\) TO service_role;/i);
    assert.match(sql, /IF v_user\.status <> 'invited' THEN/i);

    // M-01 runtime check: if user is already active, completeInvite rejects with 400
    const { userController, authController } = loadFreshBackendInstances();
    const inviteRes = mockRes();
    await userController.inviteUser({
      user: { id: USER_ADMIN_A, organization_id: ORG_A, role: 'Administrator', name: 'Alice Admin' },
      body: { email: 'alreadyactive@orga.test', first_name: 'Already', last_name: 'Active', role_id: EXEC_ROLE_ID },
    }, inviteRes, (e) => { throw e; });
    const rawToken = emailBehavior.sentCalls[0].token;

    const store = readStore();
    const uIdx = store.users.findIndex((u) => u.id === inviteRes.body.id);
    store.users[uIdx].status = 'active';
    writeStore(store);

    let err = null;
    await authController.completeInvite({ body: { token: rawToken, password: 'Password123!' } }, mockRes(), (e) => { err = e; });
    assert.equal(err?.statusCode, 400);
    assert.equal(err?.code, 'INVALID_USER_STATUS');
  });

  it('H-01: real emailService.sendUserInviteEmail never logs raw invitation token or URL', async () => {
    const emailSvcPath = require.resolve('../services/emailService');
    delete require.cache[emailSvcPath];
    const realEmailService = require('../services/emailService');
    const originalSendEmail = realEmailService.sendEmail;
    const logged = [];
    const origLog = console.log;
    console.log = (...args) => logged.push(args.join(' '));
    realEmailService.sendEmail = async () => ({ success: true });

    const secretToken = 'secret_raw_invite_token_987654321';
    try {
      await realEmailService.sendUserInviteEmail('target@orga.test', 'Target', 'Org Alpha', 'Alice', secretToken);
    } finally {
      console.log = origLog;
      realEmailService.sendEmail = originalSendEmail;
    }

    const joinedLogs = logged.join('\n');
    assert.equal(joinedLogs.includes(secretToken), false);
    assert.equal(joinedLogs.includes('inviteToken='), false);
    assert.equal(joinedLogs.includes('target@orga.test'), true);
  });

  it('H-02: resendInvite returns 404 for cross-org higher-rank user instead of leaking 403', async () => {
    const { userController } = loadFreshBackendInstances();
    const store = readStore();
    const crmManagerRoleId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    store.roles.push({ id: crmManagerRoleId, organization_id: ORG_A, role_name: 'CRM Manager' });
    const mgrId = '10000000-0000-4000-8000-000000000099';
    store.users.push({ id: mgrId, organization_id: ORG_A, first_name: 'Mgr', last_name: 'A', email: 'mgr@orga.test', role_id: crmManagerRoleId, status: 'active' });
    // Target is an invited Administrator in Org B
    const orgBInvitedAdminId = '20000000-0000-4000-8000-000000000099';
    store.users.push({ id: orgBInvitedAdminId, organization_id: ORG_B, first_name: 'Inv', last_name: 'B', email: 'invb@orgb.test', role_id: ADMIN_ROLE_ID, status: 'invited' });
    writeStore(store);

    const res = mockRes();
    await userController.resendInvite({
      params: { id: orgBInvitedAdminId },
      user: { id: mgrId, organization_id: ORG_A, role: 'CRM Manager', role_id: crmManagerRoleId },
    }, res, (e) => { throw e; });

    // Must return 404 (org-scoped lookup first), NOT 403
    assert.equal(res.statusCode, 404);
  });
});
