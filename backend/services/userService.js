const supabase = require('../config/supabase');
const { supabaseAdmin } = require('../config/supabase');
const dbClient = supabaseAdmin || supabase;
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { validatePasswordStrength } = require('../utils/passwordPolicy');

const INVITE_EXPIRY_HOURS = 72;

const hashInviteToken = (rawToken) => {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
};

/**
 * User Service
 * Handles user fetching and invitation business logic.
 */
class UserService {
  async getUsersByOrganization(organizationId) {
    if (!organizationId) {
      const error = new Error('Organization ID is required.');
      error.statusCode = 400;
      throw error;
    }

    const { data: rows, error } = await dbClient
      .from('users')
      .select('*, roles(role_name)')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false });

    if (error) {
      const err = new Error(`Failed to fetch users: ${error.message}`);
      err.statusCode = 500;
      throw err;
    }

    return (rows || []).map((u) => ({
      id: u.id,
      first_name: u.first_name,
      last_name: u.last_name,
      name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email,
      email: u.email,
      status: u.status,
      role: u.roles?.role_name || null,
      role_name: u.roles?.role_name || null,
      role_id: u.role_id,
      created_at: u.created_at,
      updated_at: u.updated_at,
    }));
  }

  async inviteUser(organizationId, { email, first_name, last_name, password, role_id }) {
    if (!organizationId) {
      const error = new Error('Organization ID is required.');
      error.statusCode = 400;
      throw error;
    }

    if (!email || !first_name) {
      const error = new Error('Email and first name are required.');
      error.statusCode = 400;
      throw error;
    }

    let password_hash = null;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      password_hash = await bcrypt.hash(password, salt);
    }

    const isUuid = (val) => Boolean(val && typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

    // Resolve valid role_id from roles table strictly scoped to organizationId or global system roles
    let validatedRoleId = null;
    if (role_id && role_id !== 'null' && role_id !== 'undefined') {
      if (isUuid(role_id)) {
        const { data: dbRole } = await dbClient
          .from('roles')
          .select('id')
          .eq('id', role_id)
          .or(`organization_id.eq.${organizationId},organization_id.is.null`)
          .maybeSingle();
        if (dbRole) validatedRoleId = dbRole.id;
      }
      if (!validatedRoleId) {
        const { data: candidateRoles } = await dbClient
          .from('roles')
          .select('id, role_name')
          .or(`organization_id.eq.${organizationId},organization_id.is.null`);
        if (candidateRoles && candidateRoles.length > 0) {
          const matched = candidateRoles.find(r => r.id === role_id || (r.role_name && r.role_name.toLowerCase().includes(String(role_id).toLowerCase())));
          if (matched) {
            validatedRoleId = matched.id;
          }
        }
      }
      if (!validatedRoleId) {
        const error = new Error('Invalid role_id for this organization.');
        error.statusCode = 400;
        throw error;
      }
    }

    const { data: newUser, error } = await dbClient
      .from('users')
      .insert([
        {
          id: crypto.randomUUID(),
          organization_id: organizationId,
          first_name,
          last_name: last_name || '',
          email,
          password_hash,
          role_id: validatedRoleId,
          status: password ? 'active' : 'invited',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ])
      .select('*, roles(role_name)')
      .single();

    if (error) {
      const err = new Error(`Failed to invite user: ${error.message}`);
      err.statusCode = 400;
      throw err;
    }

    return {
      id: newUser.id,
      first_name: newUser.first_name,
      last_name: newUser.last_name,
      email: newUser.email,
      status: newUser.status,
      role: newUser.roles?.role_name || null,
      role_name: newUser.roles?.role_name || null,
      role_id: newUser.role_id,
      created_at: newUser.created_at,
      updated_at: newUser.updated_at,
    };
  }

  async updateUser(organizationId, userId, { first_name, last_name, email, role_id, status }) {
    if (!organizationId || !userId) {
      const error = new Error('Organization ID and User ID are required.');
      error.statusCode = 400;
      throw error;
    }

    const isUuid = (val) => Boolean(val && typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

    const updateFields = {
      updated_at: new Date().toISOString(),
    };
    if (first_name !== undefined) updateFields.first_name = first_name;
    if (last_name !== undefined) updateFields.last_name = last_name;
    if (email !== undefined) updateFields.email = email;
    if (status !== undefined) updateFields.status = status;

    if (role_id !== undefined && role_id !== null && role_id !== '' && role_id !== 'null' && role_id !== 'undefined') {
      let validatedRoleId = null;
      if (isUuid(role_id)) {
        const { data: dbRole } = await dbClient
          .from('roles')
          .select('id')
          .eq('id', role_id)
          .or(`organization_id.eq.${organizationId},organization_id.is.null`)
          .maybeSingle();
        if (dbRole) validatedRoleId = dbRole.id;
      }
      if (!validatedRoleId) {
        const { data: candidateRoles } = await dbClient
          .from('roles')
          .select('id, role_name')
          .or(`organization_id.eq.${organizationId},organization_id.is.null`);
        if (candidateRoles && candidateRoles.length > 0) {
          const matched = candidateRoles.find(r => r.id === role_id || (r.role_name && r.role_name.toLowerCase().includes(String(role_id).toLowerCase())));
          if (matched) {
            validatedRoleId = matched.id;
          }
        }
      }
      if (!validatedRoleId) {
        const error = new Error('Invalid role_id for this organization.');
        error.statusCode = 400;
        throw error;
      }
      updateFields.role_id = validatedRoleId;
    }

    const { data: updatedUser, error } = await dbClient
      .from('users')
      .update(updateFields)
      .eq('id', userId)
      .eq('organization_id', organizationId)
      .select('*, roles(role_name)')
      .single();

    if (error) {
      const err = new Error(`Failed to update user: ${error.message}`);
      err.statusCode = 400;
      throw err;
    }

    return {
      id: updatedUser.id,
      first_name: updatedUser.first_name,
      last_name: updatedUser.last_name,
      email: updatedUser.email,
      status: updatedUser.status,
      role: updatedUser.roles?.role_name || null,
      role_name: updatedUser.roles?.role_name || null,
      role_id: updatedUser.role_id,
      created_at: updatedUser.created_at,
      updated_at: updatedUser.updated_at,
    };
  }

  async deleteUser(organizationId, userId, currentUserId) {
    if (!organizationId || !userId) {
      const error = new Error('Organization ID and User ID are required.');
      error.statusCode = 400;
      throw error;
    }

    if (currentUserId && userId === currentUserId) {
      const error = new Error('You cannot delete your own logged-in account.');
      error.statusCode = 400;
      throw error;
    }

    // Protect Administrator accounts from deletion
    const { data: targetUser } = await dbClient
      .from('users')
      .select('*, roles(role_name)')
      .eq('id', userId)
      .maybeSingle();

    const targetRole = String(targetUser?.roles?.role_name || targetUser?.role || '').toLowerCase();
    if (targetRole.includes('admin')) {
      const error = new Error('Administrator accounts cannot be deleted by anyone.');
      error.statusCode = 403;
      throw error;
    }

    const { error } = await dbClient
      .from('users')
      .delete()
      .eq('id', userId)
      .eq('organization_id', organizationId);

    if (error) {
      const err = new Error(`You cannot delete or edit this user account due to missing permissions or data dependencies.`);
      err.statusCode = 400;
      throw err;
    }

    return { success: true, message: 'User deleted successfully.' };
  }

  hashInviteToken(rawToken) {
    return hashInviteToken(rawToken);
  }

  /**
   * Create a persistent invitation record in public.user_invitations.
   * Revokes any prior active invitations for the same user in the organization.
   * Stores only the SHA-256 hash; returns the raw token solely for email dispatch.
   */
  async createInvitationRecord(organizationId, userId, invitedBy = null, expiresInHours = INVITE_EXPIRY_HOURS) {
    if (!organizationId || !userId) {
      const err = new Error('Organization ID and User ID are required to create an invitation.');
      err.statusCode = 400;
      throw err;
    }

    const client = supabaseAdmin || supabase;
    const nowIso = new Date().toISOString();

    // Revoke any previous unused, unrevoked invitations for this user
    const { error: revokeErr } = await client
      .from('user_invitations')
      .update({ revoked_at: nowIso })
      .eq('organization_id', organizationId)
      .eq('user_id', userId)
      .is('used_at', null)
      .is('revoked_at', null);

    if (revokeErr) {
      const err = new Error(`Failed to revoke prior invitations: ${revokeErr.message}`);
      err.statusCode = 500;
      throw err;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

    const { error: insertErr } = await client
      .from('user_invitations')
      .insert([
        {
          organization_id: organizationId,
          user_id: userId,
          invited_by: invitedBy || null,
          token_hash: tokenHash,
          expires_at: expiresAt,
          created_at: nowIso,
        },
      ]);

    if (insertErr) {
      const err = new Error(`Failed to persist invitation token: ${insertErr.message}`);
      err.statusCode = 500;
      throw err;
    }

    return { rawToken, expiresAt };
  }

  /**
   * Fetch an invited user strictly within organizationId for resending an invitation.
   */
  async getInvitedUserForResend(organizationId, userId) {
    if (!organizationId || !userId) {
      const err = new Error('Organization ID and User ID are required.');
      err.statusCode = 400;
      throw err;
    }

    const client = supabaseAdmin || supabase;
    const { data: user, error } = await client
      .from('users')
      .select('id, organization_id, first_name, last_name, email, status, role_id')
      .eq('id', userId)
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (error || !user) {
      const err = new Error('Invited user not found in your organization.');
      err.statusCode = 404;
      throw err;
    }

    if (user.status !== 'invited') {
      const err = new Error('Only pending invited users can be resent an invitation.');
      err.statusCode = 400;
      throw err;
    }

    return user;
  }

  /**
   * Verify an invitation token WITHOUT consuming it or activating the user.
   */
  async verifyInvitationToken(rawToken) {
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      const err = new Error('Invitation token is required.');
      err.statusCode = 400;
      throw err;
    }

    const client = supabaseAdmin || supabase;
    const tokenHash = hashInviteToken(rawToken.trim());

    const { data: inv, error } = await client
      .from('user_invitations')
      .select('id, organization_id, user_id, expires_at, used_at, revoked_at')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (error) {
      const err = new Error(`Failed to verify invitation: ${error.message}`);
      err.statusCode = 500;
      throw err;
    }

    if (!inv) {
      const err = new Error('Invalid invitation link.');
      err.statusCode = 401;
      throw err;
    }

    if (inv.revoked_at) {
      const err = new Error('This invitation link is no longer valid because a newer invitation was sent.');
      err.statusCode = 401;
      throw err;
    }

    if (inv.used_at) {
      const err = new Error('This invitation link has already been used.');
      err.statusCode = 401;
      throw err;
    }

    if (new Date(inv.expires_at).getTime() <= Date.now()) {
      const err = new Error('This invitation link has expired. Please ask your administrator to resend it.');
      err.statusCode = 401;
      throw err;
    }

    const { data: user, error: userErr } = await client
      .from('users')
      .select('id, email, first_name, last_name, status, organization_id, organization(*)')
      .eq('id', inv.user_id)
      .eq('organization_id', inv.organization_id)
      .maybeSingle();

    if (userErr || !user || user.status === 'disabled') {
      const err = new Error('The invited user account is no longer available.');
      err.statusCode = 401;
      throw err;
    }

    return {
      valid: true,
      email: user.email,
      first_name: user.first_name,
      organization_name: user.organization?.organization_name || 'CRM Platform',
      expires_at: inv.expires_at,
    };
  }

  /**
   * Atomically consume an invitation token, set the user's password, and activate the account.
   */
  async completeInvitation(rawToken, password) {
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.trim()) {
      const err = new Error('Invitation token is required.');
      err.statusCode = 400;
      throw err;
    }

    if (!password) {
      const err = new Error('Password is required.');
      err.statusCode = 400;
      throw err;
    }
    validatePasswordStrength(password);

    const client = supabaseAdmin || supabase;
    const tokenHash = hashInviteToken(rawToken.trim());
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(String(password), salt);

    const { data: rpcRes, error: rpcErr } = await client.rpc('consume_user_invitation', {
      p_token_hash: tokenHash,
      p_password_hash: passwordHash,
    });

    if (rpcErr) {
      const err = new Error(`Failed to complete invitation setup: ${rpcErr.message}`);
      err.statusCode = 500;
      throw err;
    }

    if (!rpcRes || rpcRes.success !== true) {
      const code = rpcRes?.code || 'INVALID_TOKEN';
      const statusMap = {
        INVALID_TOKEN: 401,
        REVOKED_TOKEN: 401,
        ALREADY_USED: 401,
        EXPIRED_TOKEN: 401,
        USER_NOT_FOUND: 404,
        USER_DISABLED: 403,
        INVALID_PASSWORD: 400,
      };
      const err = new Error(rpcRes?.message || 'Invalid or expired invitation link.');
      err.statusCode = statusMap[code] || 400;
      err.code = code;
      throw err;
    }

    const { data: activeUser, error: userErr } = await client
      .from('users')
      .select('*, organization(*), roles(*)')
      .eq('id', rpcRes.user_id)
      .eq('organization_id', rpcRes.organization_id)
      .single();

    if (userErr || !activeUser) {
      const err = new Error('Activated user account could not be loaded.');
      err.statusCode = 500;
      throw err;
    }

    return activeUser;
  }
}

module.exports = new UserService();
