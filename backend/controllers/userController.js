const userService = require('../services/userService');
const metadataService = require('../services/metadataService');
const auditService = require('../services/auditService');
const emailService = require('../services/emailService');
const supabase = require('../config/supabase');
const { supabaseAdmin } = require('../config/supabase');

/**
 * User Controller
 * Handles user management HTTP requests with strict administrative authorization and self-role modification protection.
 */
const getUsers = async (req, res, next) => {
  try {
    const organizationId = req.user?.organization_id;
    if (!organizationId) return res.status(401).json({ statusCode: 401, error: 'Unauthorized', message: 'Organization context missing.' });
    const users = await userService.getUsersByOrganization(organizationId);
    return res.status(200).json(users);
  } catch (err) {
    next(err);
  }
};

const roleService = require('../services/roleService');

const inviteUser = async (req, res, next) => {
  try {
    const organizationId = req.user?.organization_id;
    if (!organizationId) return res.status(401).json({ statusCode: 401, error: 'Unauthorized', message: 'Organization context missing.' });
    const { email, first_name, last_name, role_id } = req.body;

    // Verify user role assignment authority
    await roleService.canAssignUserRole(req.user, null, role_id, organizationId);

    // Create user with no password (status: 'invited')
    const newUser = await userService.inviteUser(organizationId, {
      email,
      first_name,
      last_name,
      password: null,
      role_id,
    });

    // Persist 72-hour hashed invitation token in PostgreSQL (never in-memory)
    const { rawToken, expiresAt } = await userService.createInvitationRecord(
      organizationId,
      newUser.id,
      req.user?.id || null
    );

    const dbClient = supabaseAdmin || supabase;
    const { data: org } = await dbClient
      .from('organization')
      .select('organization_name')
      .eq('id', organizationId)
      .maybeSingle();

    const orgName = org?.organization_name || 'Your Organization';
    const inviterName = req.user?.name || `${req.user?.first_name || ''} ${req.user?.last_name || ''}`.trim() || 'An administrator';

    let emailSent = true;
    let emailError = null;
    try {
      await emailService.sendUserInviteEmail(email, first_name, orgName, inviterName, rawToken);
    } catch (mailErr) {
      emailSent = false;
      emailError = mailErr.message || 'Failed to deliver invitation email.';
      console.error('⚠️ Invite email could not be delivered:', emailError);
    }

    auditService.logSetupActivity({
      organization_id: organizationId,
      user_id: req.user?.id,
      action: 'CREATE',
      entity_type: 'user',
      entity_id: newUser?.id,
      entity_name: email || `${first_name || ''} ${last_name || ''}`.trim(),
      module_name: 'Users',
    }).catch(err => console.error('❌ Audit log error:', err.message));

    return res.status(201).json({
      ...newUser,
      email_sent: emailSent,
      expires_at: expiresAt,
      ...(emailError ? { email_error: emailError, message: `User created, but invitation email failed to send: ${emailError}` } : { message: 'User invited and email sent successfully.' }),
    });
  } catch (err) {
    if (err?.statusCode === 403) return res.status(403).json({ statusCode: 403, error: 'Forbidden', message: err.message });
    next(err);
  }
};


const updateUser = async (req, res, next) => {
  try {
    const organizationId = req.user?.organization_id;
    if (!organizationId) return res.status(401).json({ statusCode: 401, error: 'Unauthorized', message: 'Organization context missing.' });
    const userId = req.params.id;
    const { first_name, last_name, email, role_id, status } = req.body;

    // Verify user role assignment authority (evaluates self-protection, target user rank, and new role rank)
    await roleService.canAssignUserRole(req.user, userId, role_id, organizationId);

    const updatedUser = await userService.updateUser(organizationId, userId, { first_name, last_name, email, role_id, status });

    auditService.logSetupActivity({
      organization_id: organizationId,
      user_id: req.user?.id,
      action: 'UPDATE',
      entity_type: 'user',
      entity_id: userId,
      entity_name: email || `${first_name || ''} ${last_name || ''}`.trim() || userId,
      module_name: 'Users',
    }).catch(err => console.error('❌ Audit log error:', err.message));

    return res.status(200).json(updatedUser);
  } catch (err) {
    if (err?.statusCode === 403) return res.status(403).json({ statusCode: 403, error: 'Forbidden', message: err.message });
    if (err?.statusCode === 404) return res.status(404).json({ statusCode: 404, error: 'Not Found', message: err.message });
    next(err);
  }
};

const deleteUser = async (req, res, next) => {
  try {
    // Require Administrator role
    await metadataService.checkAdminPermission(req.user);

    const organizationId = req.user?.organization_id;
    const userId = req.params.id;
    const currentUserId = req.user?.id;
    await userService.deleteUser(organizationId, userId, currentUserId);

    auditService.logSetupActivity({
      organization_id: organizationId,
      user_id: req.user?.id,
      action: 'DELETE',
      entity_type: 'user',
      entity_id: userId,
      entity_name: userId,
      module_name: 'Users',
    }).catch(err => console.error('❌ Audit log error:', err.message));

    return res.status(200).json({ success: true, message: 'User deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

const resendInvite = async (req, res, next) => {
  try {
    const organizationId = req.user?.organization_id;
    if (!organizationId) return res.status(401).json({ statusCode: 401, error: 'Unauthorized', message: 'Organization context missing.' });
    const userId = req.params.id;

    // Fetch invited user strictly within the authenticated organization first
    const targetUser = await userService.getInvitedUserForResend(organizationId, userId);

    // Verify user role assignment authority using the fetched, org-scoped targetUser object
    await roleService.canAssignUserRole(req.user, targetUser, null, organizationId);

    // Revoke previous active invitations and persist a fresh 72-hour hashed token
    const { rawToken, expiresAt } = await userService.createInvitationRecord(
      organizationId,
      targetUser.id,
      req.user?.id || null
    );

    const dbClient = supabaseAdmin || supabase;
    const { data: org } = await dbClient
      .from('organization')
      .select('organization_name')
      .eq('id', organizationId)
      .maybeSingle();

    const orgName = org?.organization_name || 'Your Organization';
    const inviterName = req.user?.name || `${req.user?.first_name || ''} ${req.user?.last_name || ''}`.trim() || 'An administrator';

    try {
      await emailService.sendUserInviteEmail(targetUser.email, targetUser.first_name, orgName, inviterName, rawToken);
    } catch (mailErr) {
      return res.status(502).json({
        success: false,
        email_sent: false,
        message: `Failed to resend invitation email: ${mailErr.message || 'Email provider unavailable.'}`,
      });
    }

    auditService.logSetupActivity({
      organization_id: organizationId,
      user_id: req.user?.id,
      action: 'UPDATE',
      entity_type: 'user',
      entity_id: targetUser.id,
      entity_name: targetUser.email,
      module_name: 'Users',
    }).catch(err => console.error('❌ Audit log error:', err.message));

    return res.status(200).json({
      success: true,
      email_sent: true,
      expires_at: expiresAt,
      message: `Invitation resent to ${targetUser.email}.`,
    });
  } catch (err) {
    if (err?.statusCode === 403) return res.status(403).json({ statusCode: 403, error: 'Forbidden', message: err.message });
    if (err?.statusCode === 404) return res.status(404).json({ statusCode: 404, error: 'Not Found', message: err.message });
    next(err);
  }
};

module.exports = {
  getUsers,
  inviteUser,
  resendInvite,
  updateUser,
  deleteUser,
};
