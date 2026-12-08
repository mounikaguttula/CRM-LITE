const authService = require('../services/authService');
const auditService = require('../services/auditService');
const userService = require('../services/userService');
const { successResponse, errorResponse } = require('../utils/response');
const supabase = require('../config/supabase');
const { supabaseAdmin } = require('../config/supabase');
const { signToken, getJwtSecret } = require('../utils/jwt');
const { validatePasswordStrength } = require('../utils/passwordPolicy');
const emailService = require('../services/emailService');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const dbClient = supabaseAdmin || supabase;
const hashResetToken = (jti) => crypto.createHash('sha256').update(String(jti || '')).digest('hex');

// In-memory rate-limit store for forgotPassword (reset tokens themselves are persisted in PostgreSQL)
const passwordResetLimiter = new Map(); // key: `${ip}:${email}`, value: Array of timestamps

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return errorResponse(res, 'Email and password are required fields.', 400);
    }

    const result = await authService.login(email, password);
    return successResponse(res, result, 'Login successful.');
  } catch (err) {
    next(err);
  }
};

const registerOrganization = async (req, res, next) => {
  try {
    const {
      orgName,
      domain,
      companyCode,
      organizationCode,
      adminEmail,
      adminPassword,
      adminName,
      firstName,
      lastName,
    } = req.body;

    if (!orgName || !adminEmail || !adminPassword) {
      return errorResponse(res, 'Organization name, admin email, and admin password are required.', 400);
    }

    const result = await authService.registerOrganization({
      orgName,
      domain,
      companyCode,
      organizationCode,
      adminEmail,
      adminPassword,
      adminName,
      firstName,
      lastName,
    });
    return successResponse(res, result, 'Organization registered successfully.', 201);
  } catch (err) {
    next(err);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return errorResponse(res, 'Email is required.', 400);
    }

    const cleanEmail = email.toLowerCase().trim();
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown-ip';

    // 1. Rate Limiting: Max 5 requests per 15 minutes per IP + Email combination
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const maxRequests = 5;
    const limitKey = `${ip}:${cleanEmail}`;

    let requests = passwordResetLimiter.get(limitKey) || [];
    // Clean up timestamps older than the window
    requests = requests.filter(ts => now - ts < windowMs);

    if (requests.length >= maxRequests) {
      return errorResponse(res, 'Too many password reset requests. Please try again in 15 minutes.', 429);
    }

    requests.push(now);
    passwordResetLimiter.set(limitKey, requests);

    // 2. Query user from database to verify existence
    const { data: user, error } = await dbClient
      .from('users')
      .select('*, organization(*)')
      .eq('email', cleanEmail)
      .maybeSingle();

    // 3. User Enumeration Prevention: If user exists, send link; if not, do nothing but return 200 OK.
    if (user && user.status === 'active') {
      const tokenUuid = crypto.randomUUID();
      const nowIso = new Date(now).toISOString();
      const expiresAtIso = new Date(now + 15 * 60 * 1000).toISOString(); // 15 minutes
      const tokenHash = hashResetToken(tokenUuid);

      // Persist hashed reset token and expiry directly on public.users (replaces any prior token)
      const { error: updateErr } = await dbClient
        .from('users')
        .update({
          password_reset_token_hash: tokenHash,
          password_reset_expires_at: expiresAtIso,
          updated_at: nowIso,
        })
        .eq('id', user.id)
        .eq('organization_id', user.organization_id);

      if (updateErr) {
        throw { statusCode: 500, message: `Failed to persist password reset token: ${updateErr.message}` };
      }

      // Sign short-lived JWT (15 mins)
      const token = jwt.sign(
        { email: cleanEmail, type: 'password_reset', jti: tokenUuid },
        getJwtSecret(),
        { expiresIn: '15m' }
      );

      const firstName = user.first_name || 'User';
      const orgName = user.organization?.organization_name || 'CRM Platform';

      // Send password reset notification
      await emailService.sendPasswordResetEmail(cleanEmail, firstName, orgName, token);
    }

    // Always return same success message
    return successResponse(
      res,
      { message: 'If an account exists for this email, a password reset link has been sent.' },
      'Password reset request completed.'
    );
  } catch (err) {
    next(err);
  }
};

const verifyResetToken = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) {
      return errorResponse(res, 'Verification token is required.', 400);
    }

    // 1. Verify and decode JWT
    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch (err) {
      return errorResponse(res, 'Invalid or expired password reset link. Please request a new one.', 401);
    }

    const { email, type, jti } = decoded;

    if (type !== 'password_reset' || !jti) {
      return errorResponse(res, 'Invalid token claim details.', 401);
    }

    // 2. Atomically consume token on public.users (single-use, unexpired)
    const nowIso = new Date().toISOString();
    const tokenHash = hashResetToken(jti);
    const { data: user, error } = await dbClient
      .from('users')
      .update({
        password_reset_token_hash: null,
        password_reset_expires_at: null,
        updated_at: nowIso,
      })
      .eq('password_reset_token_hash', tokenHash)
      .gt('password_reset_expires_at', nowIso)
      .select('*, organization(*), roles(*)')
      .maybeSingle();

    if (error || !user || (user.status !== 'active' && user.status !== 'invited')) {
      return errorResponse(res, 'Password reset link is invalid, expired, or has already been used. Please request a new one.', 401);
    }

    // If this was an invite token, activate the user account
    if (user.status === 'invited') {
      await dbClient
        .from('users')
        .update({ status: 'active', updated_at: new Date().toISOString() })
        .eq('id', user.id);
    }

    // 5. Generate standard long-lived token (7d) using trusted DB role
    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
    const initials = fullName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
    const resolvedRole = user.roles?.role_name || 'User';

    const tokenPayload = {
      id: user.id,
      email: user.email,
      name: fullName,
      role: resolvedRole,
      role_id: user.role_id || null,
      organization_id: user.organization_id,
    };

    const sessionToken = signToken(tokenPayload);

    const userProfile = {
      id: user.id,
      name: fullName,
      email: user.email,
      role: resolvedRole,
      role_id: user.role_id || null,
      organization_id: user.organization_id,
      avatar: initials || 'U',
      organization: user.organization ? {
        id: user.organization.id,
        name: user.organization.organization_name,
        code: user.organization.organization_code,
        plan: user.organization.subscription_plan,
      } : null,
    };

    // Start audit log session for reset token login
    try {
      await auditService.startSession({
        organization_id: user.organization_id,
        user_id: user.id,
        user_email: user.email,
        name: fullName,
      });
    } catch (auditErr) {
      console.error('❌ Audit startSession error in verifyResetToken:', auditErr.message);
    }

    return successResponse(res, { token: sessionToken, user: userProfile }, 'Password reset token verification successful.');
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res, next) => {
  try {
    const userProfile = await authService.getUserProfile(req.user.id);
    return successResponse(res, userProfile, 'User profile fetched successfully.');
  } catch (err) {
    next(err);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const { password } = req.body;
    const userId = req.user.id;

    if (!password) {
      return errorResponse(res, 'Password is required.', 400);
    }

    validatePasswordStrength(password);

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const { data: updatedUser, error } = await dbClient
      .from('users')
      .update({
        password_hash: passwordHash,
        password_reset_token_hash: null,
        password_reset_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select('email, first_name, organization(organization_name)')
      .maybeSingle();

    if (error) {
      return errorResponse(res, `Failed to update password: ${error.message}`, 400);
    }

    if (!updatedUser?.email) {
      return errorResponse(res, 'User record not found after password update.', 404);
    }

    await auditService.revokeUserSessions({
      organization_id: req.user?.organization_id,
      user_id: userId,
      reason: 'PASSWORD_RESET',
    });

    let confirmationEmailSent = true;
    try {
      await emailService.sendPasswordResetConfirmationEmail(
        updatedUser.email,
        updatedUser.first_name,
        updatedUser.organization?.organization_name
      );
    } catch (mailErr) {
      confirmationEmailSent = false;
      console.error(
        `[resetPassword] Password updated for user ${userId}, but confirmation email failed:`,
        mailErr.message
      );
    }

    return successResponse(res, { confirmationEmailSent }, 'Password reset successfully.');
  } catch (err) {
    next(err);
  }
};

const logout = async (req, res, next) => {
  try {
    const user = req.user;
    if (user && user.id && user.organization_id) {
      await auditService.endSession({
        organization_id: user.organization_id,
        user_id: user.id,
        reason: 'LOGOUT',
        logout_reason: 'LOGOUT',
      });
    }
    return successResponse(res, null, 'Logged out successfully.');
  } catch (err) {
    next(err);
  }
};

const ping = async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.id || !user.organization_id) {
      return errorResponse(res, 'Unauthorized: User session info missing.', 401);
    }

    await auditService.updateLastActivity({
      organization_id: user.organization_id,
      user_id: user.id,
      user_email: user.email,
      name: user.name,
    });

    return successResponse(res, null, 'Session active.');
  } catch (err) {
    next(err);
  }
};

const idleTimeout = async (req, res, next) => {
  try {
    const user = req.user;
    if (user && user.id && user.organization_id) {
      await auditService.endSession({
        organization_id: user.organization_id,
        user_id: user.id,
        reason: 'SESSION_EXPIRED',
        logout_reason: 'IDLE_TIMEOUT',
      });
    }
    return successResponse(res, null, 'Session closed due to idle timeout.');
  } catch (err) {
    next(err);
  }
};

const verifyInvite = async (req, res, next) => {
  try {
    const { token } = req.body || {};
    if (!token) {
      return errorResponse(res, 'Invitation token is required.', 400);
    }

    const inviteInfo = await userService.verifyInvitationToken(token);
    return successResponse(res, inviteInfo, 'Invitation verified.');
  } catch (err) {
    next(err);
  }
};

const completeInvite = async (req, res, next) => {
  try {
    const { token, password } = req.body || {};
    if (!token) {
      return errorResponse(res, 'Invitation token is required.', 400);
    }
    if (!password) {
      return errorResponse(res, 'Password is required.', 400);
    }

    const user = await userService.completeInvitation(token, password);

    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
    const initials = fullName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();
    const resolvedRole = user.roles?.role_name || 'User';

    const tokenPayload = {
      id: user.id,
      email: user.email,
      name: fullName,
      role: resolvedRole,
      role_id: user.role_id || null,
      organization_id: user.organization_id,
    };

    const sessionToken = signToken(tokenPayload);

    const userProfile = {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      name: fullName,
      email: user.email,
      role: resolvedRole,
      role_id: user.role_id || null,
      organization_id: user.organization_id,
      avatar: initials || 'U',
      organization: user.organization ? {
        id: user.organization.id,
        name: user.organization.organization_name,
        code: user.organization.organization_code,
        plan: user.organization.subscription_plan,
      } : null,
    };

    try {
      await auditService.startSession({
        organization_id: user.organization_id,
        user_id: user.id,
        user_email: user.email,
        name: fullName,
      });
    } catch (auditErr) {
      console.error('❌ Audit startSession error in completeInvite:', auditErr.message);
    }

    return successResponse(res, { token: sessionToken, user: userProfile }, 'Account activated successfully.');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  login,
  registerOrganization,
  forgotPassword,
  verifyResetToken,
  verifyInvite,
  completeInvite,
  resetPassword,
  getMe,
  logout,
  ping,
  idleTimeout,
};