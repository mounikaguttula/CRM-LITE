const bcrypt = require('bcryptjs');
const { signToken } = require('../utils/jwt');
const { validatePasswordStrength } = require('../utils/passwordPolicy');
const supabase = require('../config/supabase');
const { supabaseAdmin } = require('../config/supabase');
const auditService = require('./auditService');

const dbClient = supabaseAdmin || supabase;

const login = async (email, password) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  // Query users table joined with Organization and Roles (Case-insensitive email lookup)
  const { data: user, error } = await dbClient
    .from('users')
    .select('*, organization(*), roles(*)')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (error || !user || !user.password_hash) {
    throw { statusCode: 401, message: 'Invalid email or password.' };
  }

  // Compare hashed password before revealing account status
  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw { statusCode: 401, message: 'Invalid email or password.' };
  }

  // Enforce active account status
  if (user.status !== 'active') {
    throw { statusCode: 401, message: 'Account is not active. Please contact your administrator.' };
  }

  const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
  const initials = fullName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const resolvedRole = user.roles?.role_name || 'User';

  const tokenPayload = {
    id: user.id,
    email: user.email,
    name: fullName,
    role: resolvedRole,
    role_id: user.role_id,
    organization_id: user.organization_id,
  };

  const token = signToken(tokenPayload);

  const userProfile = {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    name: fullName,
    email: user.email,
    role: resolvedRole,
    role_id: user.role_id,
    organization_id: user.organization_id,
    avatar: initials || 'U',
    organization: user.organization ? {
      id: user.organization.id,
      name: user.organization.organization_name,
      code: user.organization.organization_code,
      plan: user.organization.subscription_plan,
    } : null,
  };

  // Start audit log session for successful login
  try {
    await auditService.startSession({
      organization_id: user.organization_id,
      user_id: user.id,
      user_email: user.email,
      name: fullName,
    });
  } catch (auditErr) {
    console.error('❌ Audit startSession error in login:', auditErr.message);
  }

  return { token, user: userProfile };
};

const registerOrganization = async ({
  orgName,
  domain,
  companyCode,
  organizationCode,
  adminEmail,
  adminPassword,
  adminName,
  firstName,
  lastName,
}) => {
  let resolvedFirstName = firstName ? String(firstName).trim() : '';
  let resolvedLastName = lastName ? String(lastName).trim() : '';

  if (!resolvedFirstName && adminName) {
    const parts = String(adminName).trim().split(/\s+/).filter(Boolean);
    resolvedFirstName = parts[0] || '';
    resolvedLastName = parts.slice(1).join(' ') || '';
  }

  resolvedFirstName = resolvedFirstName || 'Admin';
  resolvedLastName = resolvedLastName || 'User';

  validatePasswordStrength(adminPassword);

  // 1. Insert into Organization
  const { data: org, error: orgError } = await dbClient
    .from('organization')
    .insert([{
      organization_name: orgName,
      organization_code: organizationCode || companyCode || `CODE_${Date.now()}`,
      subscription_plan: 'enterprise',
      status: 'active',
    }])
    .select()
    .single();

  if (orgError || !org) {
    throw { statusCode: 400, message: `Failed to create organization: ${orgError?.message || 'Unknown error'}` };
  }

  // Compensating rollback helper if subsequent setup steps fail
  const rollbackOrg = async () => {
    try {
      await dbClient.from('organization').delete().eq('id', org.id);
    } catch (rbErr) {
      console.error('❌ Organization rollback error:', rbErr.message);
    }
  };

  try {
    // 2. Provision org-scoped standard roles so each tenant owns its own mutable role hierarchy
    let adminRoleId = null;
    const { data: existingAdminRole } = await dbClient
      .from('roles')
      .select('id, role_name')
      .eq('organization_id', org.id)
      .ilike('role_name', '%admin%')
      .limit(1)
      .maybeSingle();

    if (existingAdminRole?.id) {
      adminRoleId = existingAdminRole.id;
    } else {
      const { data: createdAdminRole, error: roleCreateErr } = await dbClient
        .from('roles')
        .insert([{
          organization_id: org.id,
          role_name: 'Administrator',
          description: 'Full administrative access to all CRM features.',
          is_system: false,
          parent_role_id: null,
        }])
        .select('id')
        .single();

      if (roleCreateErr || !createdAdminRole?.id) {
        throw { statusCode: 400, message: `Failed to provision Administrator role: ${roleCreateErr?.message || 'Unknown error'}` };
      }
      adminRoleId = createdAdminRole.id;

      // Provision standard subordinate roles scoped to this organization
      const standardSubRoles = [
        { role_name: 'CRM Manager', description: 'Full management access to sales and customer operations.', parent_role_id: adminRoleId },
        { role_name: 'CRM Manager Clone', description: 'CRM CRUD access according to assigned department/team scope.', parent_role_id: null },
        { role_name: 'CRM Executive', description: 'Standard operational access to leads, accounts, and tasks.', parent_role_id: null },
        { role_name: 'Relationship Manager', description: 'Access to manage client relationships, deals, and communication.', parent_role_id: null },
        { role_name: 'Read Only User', description: 'Read-only access across all standard CRM objects and reports.', parent_role_id: null },
      ];

      let prevRoleId = adminRoleId;
      for (const sr of standardSubRoles) {
        const parentId = sr.role_name === 'Relationship Manager' || sr.role_name === 'Read Only User'
          ? prevRoleId
          : prevRoleId;
        const { data: insertedSub } = await dbClient
          .from('roles')
          .insert([{
            organization_id: org.id,
            role_name: sr.role_name,
            description: sr.description,
            is_system: false,
            parent_role_id: parentId,
          }])
          .select('id')
          .maybeSingle();
        if (insertedSub?.id && sr.role_name !== 'Relationship Manager') {
          prevRoleId = insertedSub.id;
        }
      }
    }

    // 3. Hash Password
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(adminPassword, salt);

    // 4. Create Admin User
    const { data: user, error: userError } = await dbClient
      .from('users')
      .insert([{
        organization_id: org.id,
        first_name: resolvedFirstName,
        last_name: resolvedLastName,
        email: String(adminEmail || '').trim().toLowerCase(),
        role_id: adminRoleId,
        password_hash,
        status: 'active',
      }])
      .select()
      .single();

    if (userError || !user) {
      throw { statusCode: 400, message: `Failed to create admin user: ${userError?.message || 'Unknown error'}` };
    }

    const fullName = `${user.first_name} ${user.last_name}`.trim();
    const token = signToken({
      id: user.id,
      email: user.email,
      name: fullName,
      role: 'Administrator',
      role_id: user.role_id,
      organization_id: org.id,
    });

    // Start audit log session for organization registration login
    try {
      await auditService.startSession({
        organization_id: org.id,
        user_id: user.id,
        user_email: user.email,
        name: fullName,
      });
    } catch (auditErr) {
      console.error('❌ Audit startSession error in registerOrganization:', auditErr.message);
    }

    return {
      organization: org,
      user: {
        id: user.id,
        name: fullName,
        email: user.email,
        role: 'Administrator',
        role_id: user.role_id,
        organization_id: org.id,
      },
      token,
    };
  } catch (err) {
    await rollbackOrg();
    throw err;
  }
};

const getUserProfile = async (userId) => {
  const { data: user, error } = await dbClient
    .from('users')
    .select('*, organization(*), roles(*)')
    .eq('id', userId)
    .single();

  if (error || !user) {
    throw { statusCode: 404, message: 'User profile not found.' };
  }

  const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
  const initials = fullName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const roleName = user.roles?.role_name || 'User';

  return {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    name: fullName,
    email: user.email,
    role: roleName,
    role_id: user.role_id,
    status: user.status || 'active',
    organization_id: user.organization_id,
    avatar: initials || 'U',
    organization: user.organization ? {
      id: user.organization.id,
      name: user.organization.organization_name,
      code: user.organization.organization_code,
      plan: user.organization.subscription_plan,
    } : null,
  };
};

module.exports = {
  login,
  registerOrganization,
  getUserProfile,
};
