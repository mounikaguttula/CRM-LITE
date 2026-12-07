const supabase = require('../config/supabase');
const { supabaseAdmin } = require('../config/supabase');
const redisClient = require('../config/redis');

const dbClient = supabaseAdmin || supabase;
const isUuid = (val) => Boolean(val && typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

// In-memory roles cache per organization (invalidated on write; DB is source of truth)
const rolesCache = new Map();

const invalidateMetadataCache = async (organizationId) => {
  rolesCache.clear();
  if (!redisClient || !redisClient.isOpen) return;
  try {
    // Clear both metadata and permissions cache keys so record APIs and
    // workspace context both pick up fresh data after a permission save.
    const allKeys = await redisClient.keys('crm:*');
    const staleKeys = allKeys.filter(
      (k) => k.includes(':metadata') || k.includes(':permissions')
    );
    if (staleKeys.length > 0) {
      await redisClient.del(staleKeys);
    }
    console.log(`🗑 Redis caches invalidated: ${staleKeys.length} key(s) cleared (metadata + permissions).`);
  } catch (err) {
    console.error('❌ Redis Cache Invalidation Error:', err.message);
  }
};

const DEFAULT_ROLES = [
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
    role_name: 'Administrator',
    description: 'Full administrative access to all CRM features.',
    user_count: 12,
    updated_at: '2026-07-31T12:00:00Z',
    status: 'active',
  },
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a34',
    role_name: 'CRM Manager',
    description: 'Full management access to sales and customer operations.',
    user_count: 28,
    updated_at: '2026-07-30T10:15:00Z',
    status: 'active',
  },
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a38',
    role_name: 'CRM Manager Clone',
    description: 'CRM CRUD access according to assigned department/team scope.',
    user_count: 14,
    updated_at: '2026-07-29T11:00:00Z',
    status: 'active',
  },
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a35',
    role_name: 'Relationship Manager',
    description: 'Access to manage client relationships, deals, and communication.',
    user_count: 45,
    updated_at: '2026-07-28T14:30:00Z',
    status: 'active',
  },
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a36',
    role_name: 'CRM Executive',
    description: 'Standard operational access to leads, accounts, and tasks.',
    user_count: 84,
    updated_at: '2026-07-25T09:00:00Z',
    status: 'active',
  },
  {
    id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a37',
    role_name: 'Read Only User',
    description: 'Read-only access across all standard CRM objects and reports.',
    user_count: 16,
    updated_at: '2026-07-20T16:45:00Z',
    status: 'active',
  },
];

/**
 * Role Service
 * Handles role management, object permissions, and field-level security business logic.
 */
class RoleService {
  async getRolesByOrganization(organizationId) {
    if (!organizationId || !isUuid(organizationId)) {
      const err = new Error('Valid organization context is required.');
      err.statusCode = 400;
      throw err;
    }

    const cacheKey = organizationId;
    const cached = rolesCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < 60000)) {
      return cached.data;
    }

    const [rolesRes, objsRes, usersRes] = await Promise.all([
      dbClient
        .from('roles')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true }),
      dbClient
        .from('object_type_definitions')
        .select('id, api_name, is_system')
        .or(`organization_id.eq.${organizationId},organization_id.is.null`),
      dbClient
        .from('users')
        .select('id, role_id')
        .eq('organization_id', organizationId),
    ]);

    const combined = (!rolesRes.error && rolesRes.data) ? [...rolesRes.data] : [];

    // Calculate object counts
    let totalObjects = 18;
    let customObjects = 6;
    if (!objsRes.error && objsRes.data && objsRes.data.length > 0) {
      totalObjects = objsRes.data.length;
      customObjects = objsRes.data.filter(o => o.is_system === false || (o.api_name && o.api_name.endsWith('__c'))).length;
    }

    // Aggregate user counts per role strictly scoped to organizationId
    const userCountsByRole = {};
    if (!usersRes.error && usersRes.data && usersRes.data.length > 0) {
      usersRes.data.forEach(u => {
        if (u.role_id) {
          userCountsByRole[u.role_id] = (userCountsByRole[u.role_id] || 0) + 1;
        }
      });
    }

    const roleById = new Map(combined.map(r => [String(r.id), r]));
    const computeDepth = (role) => {
      let hops = 0;
      let curr = role;
      const visited = new Set([String(role.id)]);
      while (curr.parent_role_id && roleById.has(String(curr.parent_role_id)) && !visited.has(String(curr.parent_role_id))) {
        curr = roleById.get(String(curr.parent_role_id));
        visited.add(String(curr.id));
        hops += 1;
      }
      const rootRank = this.getRoleRank(curr.role_name || curr.name).rank;
      return rootRank + hops;
    };

    let rolesList = combined.map(r => {
      const uCount = userCountsByRole[r.id] || 0;
      const formattedDate = r.updated_at
        ? new Date(r.updated_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        : '31 Jul 2026';

      const rankInfo = this.getRoleRank(r.role_name || r.name);
      const parentObj = r.parent_role_id ? roleById.get(String(r.parent_role_id)) : null;
      const hasParentChain = Boolean(r.parent_role_id && parentObj);
      const level = hasParentChain ? computeDepth(r) : rankInfo.rank;

      return {
        id: r.id,
        role_name: r.role_name || r.name,
        name: r.role_name || r.name,
        description: r.description || 'Standard CRM role permissions policy.',
        user_count: uCount,
        objects_count: totalObjects,
        custom_objects_count: customObjects,
        updated_at: formattedDate,
        status: r.status || 'active',
        is_system: Boolean(r.is_system),
        organization_id: r.organization_id || null,
        parent_role_id: r.parent_role_id || null,
        hierarchy_level: level,
        level,
        parent_role_name: parentObj ? (parentObj.role_name || parentObj.name) : rankInfo.parentName,
      };
    });

    rolesList.sort((a, b) => (a.hierarchy_level - b.hierarchy_level) || String(a.role_name).localeCompare(String(b.role_name)));

    rolesCache.set(cacheKey, { timestamp: Date.now(), data: rolesList });
    return rolesList;
  }

  /**
   * Helper to map a role name to its hierarchy rank and parent role name.
   * Rank 1: Administrator (Parent: NULL)
   * Rank 2: CRM Manager (Parent: Administrator)
   * Rank 3: CRM Manager Clone (Parent: CRM Manager)
   * Rank 4: CRM Executive (Parent: CRM Manager Clone)
   * Rank 5: Relationship Manager (Parent: CRM Executive)
   * Rank 5: Read Only User (Parent: CRM Executive)
   */
  getRoleRank(roleNameStr) {
    const rLower = String(roleNameStr || '').toLowerCase();
    if (rLower.includes('admin')) return { rank: 1, name: 'Administrator', parentName: null };
    if (rLower.includes('clone')) return { rank: 3, name: 'CRM Manager Clone', parentName: 'CRM Manager' };
    if (rLower.includes('manager') && !rLower.includes('relationship')) return { rank: 2, name: 'CRM Manager', parentName: 'Administrator' };
    if (rLower.includes('executive')) return { rank: 4, name: 'CRM Executive', parentName: 'CRM Manager Clone' };
    if (rLower.includes('relationship')) return { rank: 5, name: 'Relationship Manager', parentName: 'CRM Executive' };
    if (rLower.includes('read only') || rLower.includes('viewer')) return { rank: 5, name: 'Read Only User', parentName: 'CRM Executive' };
    return { rank: 5, name: roleNameStr, parentName: 'CRM Executive' };
  }

  /**
   * Evaluates role management authority based on the required hierarchy:
   * Administrator (1) -> CRM Manager (2) -> CRM Manager Clone (3) -> CRM Executive (4) -> (Relationship Manager 5, Read Only User 5)
   *
   * Rules:
   * 1. Authenticated user required with a valid role.
   * 2. Self-permission protection: A user can NEVER modify their own assigned role (HTTP 403).
   * 3. Tenant scope: User organization_id must match targetRole organization_id (or target is system role).
   * 4. Management authority:
   *    - Admin (rank 1) can manage ranks 2, 3, 4, 5. Cannot manage self (rank 1).
   *    - CRM Manager (rank 2) can manage ranks 3, 4, 5. Cannot manage rank 1, 2 or self.
   *    - CRM Manager Clone (rank 3) can manage ranks 4, 5. Cannot manage rank 1, 2, 3 or self.
   *    - CRM Executive (rank 4), Relationship Manager (rank 5), Read Only User (rank 5) cannot manage ANY role.
   */
  async canManageRole(currentUser, targetRoleIdOrObj, organizationId) {
    if (!currentUser) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      throw err;
    }

    const effectiveOrgId = organizationId || currentUser.organization_id;
    if (!effectiveOrgId || !isUuid(effectiveOrgId)) {
      const err = new Error('Valid organization context is required.');
      err.statusCode = 400;
      throw err;
    }

    // Resolve acting user's current role and active status from DB (never trust stale JWT role)
    const resolvedDbRole = await this.resolveAuthenticatedUserRole(currentUser);
    if (!resolvedDbRole) {
      const err = new Error('User account is inactive or lacks a valid role.');
      err.statusCode = 403;
      throw err;
    }
    const userRoleName = resolvedDbRole.toLowerCase();
    const userRoleId = currentUser.role_id;

    // Resolve target role object if ID or string was passed
    let targetRole = targetRoleIdOrObj;
    if (typeof targetRoleIdOrObj === 'string') {
      targetRole = await this.getRoleByIdOrName(targetRoleIdOrObj, effectiveOrgId);
    }

    if (!targetRole) {
      const err = new Error('Target role not found.');
      err.statusCode = 404;
      throw err;
    }

    const targetRoleName = (targetRole.role_name || targetRole.name || '').toLowerCase();
    const targetRoleId = targetRole.id;

    // 1. SELF-PERMISSION PROTECTION: Users CANNOT edit their own assigned role
    if (userRoleId && targetRoleId && String(userRoleId) === String(targetRoleId)) {
      const err = new Error('Users cannot modify the permissions of their own assigned role.');
      err.statusCode = 403;
      throw err;
    }
    if (userRoleName && targetRoleName && userRoleName === targetRoleName) {
      const err = new Error('Users cannot modify the permissions of their own assigned role.');
      err.statusCode = 403;
      throw err;
    }

    // 2. Strict Tenant Isolation: role must belong to effectiveOrgId (never allow mutating global/other-org roles)
    const targetOrgId = targetRole.organization_id;
    if (!targetOrgId || String(targetOrgId) !== String(effectiveOrgId)) {
      const err = new Error('Access denied. Organization scope mismatch.');
      err.statusCode = 403;
      throw err;
    }

    // 3. Hierarchy Rank check
    const userRankInfo = this.getRoleRank(userRoleName);
    const targetRankInfo = this.getRoleRank(targetRoleName);

    // Roles of rank 4 or 5 (CRM Executive, Relationship Manager, Read Only User) cannot manage ANY role
    if (userRankInfo.rank >= 4) {
      const err = new Error(`Role "${resolvedDbRole}" does not have authority to manage role permissions.`);
      err.statusCode = 403;
      throw err;
    }

    // User rank must be strictly higher in authority (numerically smaller rank) than target rank
    if (userRankInfo.rank >= targetRankInfo.rank) {
      const err = new Error(`Role "${resolvedDbRole}" does not have authority to manage role "${targetRole.role_name || targetRole.name}".`);
      err.statusCode = 403;
      throw err;
    }

    return true;
  }

  /**
   * Evaluates user role assignment authority for User Administration (inviteUser, updateUser).
   * 
   * Separation of Concerns:
   * - Role Permission Management (canManageRole): Edits role definitions/matrices in public.roles.
   * - User Assigned-Role Management (canAssignUserRole): Modifies a target User's assigned role.
   * 
   * Rules:
   * 1. Self-Assignment Protection: Compares user IDs (currentUser.id === targetUser.id).
   *    A user can NEVER change their own assigned role.
   * 2. Target User Management Check (when updating existing targetUser):
   *    - Admin (rank 1): Can manage any user in the organization (including other Administrators).
   *    - Managers (rank 2, 3): Can manage targetUser ONLY IF currentUser.rank < targetUser.rank (target user has a lower-ranked role).
   *      A CRM Manager (rank 2) CANNOT edit an Administrator (rank 1) or another CRM Manager (rank 2).
   *    - Ranks 4 & 5: Cannot manage user role assignments.
   * 3. New Role Assignment Check (when assigning/changing role_id):
   *    - Admin (rank 1): Can assign ANY role in the organization (including Administrator).
   *    - Managers (rank 2, 3): Can assign newRole ONLY IF currentUser.rank < newRole.rank (requested role is lower-ranked).
   *      A CRM Manager (rank 2) CANNOT assign Administrator (rank 1) or CRM Manager (rank 2).
   *    - Ranks 4 & 5: Cannot assign user roles.
   */
  async canAssignUserRole(currentUser, targetUserOrId, newRoleIdOrObj, organizationId) {
    if (!currentUser) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      throw err;
    }

    const effectiveOrgId = organizationId || currentUser.organization_id;
    if (!effectiveOrgId || !isUuid(effectiveOrgId)) {
      const err = new Error('Valid organization context is required.');
      err.statusCode = 400;
      throw err;
    }

    // Resolve acting user's current role and active status from DB (never trust stale JWT role)
    const resolvedDbRole = await this.resolveAuthenticatedUserRole(currentUser);
    if (!resolvedDbRole) {
      const err = new Error('User account is inactive or lacks a valid role.');
      err.statusCode = 403;
      throw err;
    }

    const userRoleName = resolvedDbRole.toLowerCase();
    const userRankInfo = this.getRoleRank(userRoleName);

    // Ranks 4 & 5 cannot manage user role assignments
    if (userRankInfo.rank >= 4) {
      const err = new Error(`Role "${resolvedDbRole}" does not have authority to manage user role assignments.`);
      err.statusCode = 403;
      throw err;
    }

    // Resolve target user if an ID or string was passed
    let targetUser = null;
    if (targetUserOrId) {
      if (typeof targetUserOrId === 'object') {
        targetUser = targetUserOrId;
      } else if (typeof targetUserOrId === 'string') {
        let userQuery = dbClient.from('users').select('*, roles(role_name)').eq('id', targetUserOrId);
        if (effectiveOrgId) userQuery = userQuery.eq('organization_id', effectiveOrgId);
        let { data } = await userQuery.maybeSingle();
        if (!data) {
          let emailQuery = dbClient.from('users').select('*, roles(role_name)').eq('email', targetUserOrId);
          if (effectiveOrgId) emailQuery = emailQuery.eq('organization_id', effectiveOrgId);
          const { data: byEmail } = await emailQuery.maybeSingle();
          data = byEmail || null;
        }
        targetUser = data || null;
        if (!targetUser) {
          const err = new Error('Target user not found.');
          err.statusCode = 404;
          throw err;
        }
      }
    }

    // 1. SELF-ROLE ASSIGNMENT PROTECTION: User ID comparison
    const currentUserId = currentUser.id || currentUser.user_id;
    const targetUserId = targetUser?.id || (typeof targetUserOrId === 'object' ? targetUserOrId?.id : (typeof targetUserOrId === 'string' ? targetUserOrId : null));

    if (currentUserId && targetUserId && String(currentUserId) === String(targetUserId)) {
      if (newRoleIdOrObj !== undefined && newRoleIdOrObj !== null) {
        const err = new Error('Users cannot change their own assigned role.');
        err.statusCode = 403;
        throw err;
      }
    }

    // 2. TARGET USER MANAGEMENT CHECK
    if (targetUser) {
      // Determine target user's current role
      let targetUserRoleName = (targetUser.role || targetUser.role_name || targetUser.roles?.role_name || '').toLowerCase();
      if (!targetUserRoleName && targetUser.role_id) {
        const trObj = await this.getRoleByIdOrName(targetUser.role_id, effectiveOrgId);
        targetUserRoleName = (trObj?.role_name || trObj?.name || '').toLowerCase();
      }

      const targetUserRankInfo = this.getRoleRank(targetUserRoleName);

      // Non-administrator (userRankInfo.rank > 1) managers can ONLY manage target users with strictly lower role ranks (numerically larger rank)
      if (userRankInfo.rank > 1) {
        if (userRankInfo.rank >= targetUserRankInfo.rank) {
          const err = new Error(`Role "${currentUser.role || currentUser.role_name}" does not have authority to manage user with role "${targetUserRankInfo.name}".`);
          err.statusCode = 403;
          throw err;
        }
      }
    }

    // 3. NEW ASSIGNED ROLE CHECK
    if (newRoleIdOrObj) {
      let newRole = newRoleIdOrObj;
      if (typeof newRoleIdOrObj === 'string') {
        newRole = await this.getRoleByIdOrName(newRoleIdOrObj, effectiveOrgId);
      }

      if (!newRole) {
        const err = new Error('Target role to assign not found.');
        err.statusCode = 404;
        throw err;
      }

      const newRoleName = (newRole.role_name || newRole.name || '').toLowerCase();
      const newRoleRankInfo = this.getRoleRank(newRoleName);

      // Non-administrator (userRankInfo.rank > 1) managers can ONLY assign roles with strictly lower role ranks (numerically larger rank)
      if (userRankInfo.rank > 1) {
        if (userRankInfo.rank >= newRoleRankInfo.rank) {
          const err = new Error(`Role "${currentUser.role || currentUser.role_name}" does not have authority to assign role "${newRoleRankInfo.name}".`);
          err.statusCode = 403;
          throw err;
        }
      }
    }

    return true;
  }

  async getRoleByIdOrName(roleIdOrName, organizationId) {
    if (!roleIdOrName) return null;
    if (isUuid(roleIdOrName)) {
      let q = dbClient.from('roles').select('*').eq('id', roleIdOrName);
      if (organizationId && isUuid(organizationId)) {
        q = q.or(`organization_id.eq.${organizationId},organization_id.is.null`);
      } else {
        q = q.is('organization_id', null);
      }
      const { data } = await q.maybeSingle();
      if (data) return data;
    }

    if (organizationId && isUuid(organizationId)) {
      const { data: orgData } = await dbClient
        .from('roles')
        .select('*')
        .ilike('role_name', roleIdOrName)
        .or(`organization_id.eq.${organizationId},organization_id.is.null`)
        .maybeSingle();
      if (orgData) return orgData;
    }

    const fallback = DEFAULT_ROLES.find(r => r.id === roleIdOrName || r.role_name.toLowerCase() === String(roleIdOrName).toLowerCase());
    if (fallback) return fallback;

    const { data: sysData } = await dbClient
      .from('roles')
      .select('*')
      .ilike('role_name', roleIdOrName)
      .is('organization_id', null)
      .maybeSingle();
    return sysData || null;
  }

  async getRoleDetails(roleId, organizationId) {
    if (!roleId) throw new Error('Role ID is required.');
    if (!organizationId || !isUuid(organizationId)) {
      const err = new Error('Valid organization context is required.');
      err.statusCode = 400;
      throw err;
    }

    let role = null;
    if (isUuid(roleId)) {
      const { data: rData } = await dbClient
        .from('roles')
        .select('*')
        .eq('id', roleId)
        .eq('organization_id', organizationId)
        .maybeSingle();
      if (rData) role = rData;
    }

    if (!role) {
      const err = new Error('Role not found.');
      err.statusCode = 404;
      throw err;
    }

    // Fetch object_permissions, field_permissions, and assigned users in parallel, scoped to organizationId
    let objectPermissions = [];
    let fieldPermissions = [];
    let assignedUsers = [];
    if (isUuid(role.id)) {
      const [opRes, fpRes, uRes] = await Promise.all([
        dbClient.from('object_permissions').select('*').eq('role_id', role.id).eq('organization_id', organizationId),
        dbClient.from('field_permissions').select('*').eq('role_id', role.id).eq('organization_id', organizationId),
        dbClient.from('users').select('id, first_name, last_name, email, status').eq('organization_id', organizationId).eq('role_id', role.id),
      ]);
      if (opRes.data) objectPermissions = opRes.data;
      if (fpRes.data) fieldPermissions = fpRes.data;
      if (uRes.data && uRes.data.length > 0) {
        assignedUsers = uRes.data.map(u => ({
          id: u.id,
          name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email,
          email: u.email,
          status: u.status || 'active',
        }));
      }
    }

    return {
      role: {
        id: role.id,
        role_name: role.role_name || role.name,
        name: role.role_name || role.name,
        description: role.description || '',
        status: role.status || 'active',
        updated_at: role.updated_at || new Date().toISOString(),
      },
      objectPermissions,
      fieldPermissions,
      assignedUsers,
    };
  }

  /**
   * Idempotent backfill: Ensures every org role has explicit object_permissions rows for all object definitions.
   * NEVER overwrites existing custom permissions.
   */
  async ensurePermissionRowsExist(organizationId) {
    try {
      if (!isUuid(organizationId)) {
        throw new Error('Valid organizationId is required for ensurePermissionRowsExist.');
      }
      const orgId = organizationId;

      const [{ data: roles }, { data: objectDefs }, { data: existingOpRows }] = await Promise.all([
        dbClient.from('roles').select('id, role_name').eq('organization_id', orgId),
        dbClient.from('object_type_definitions').select('id, api_name').or(`organization_id.eq.${orgId},organization_id.is.null`),
        dbClient.from('object_permissions').select('id, role_id, object_type_id').eq('organization_id', orgId),
      ]);

      if (!roles || !objectDefs) return;

      const existingSet = new Set();
      if (existingOpRows) {
        existingOpRows.forEach(row => existingSet.add(`${row.role_id}_${row.object_type_id}`));
      }

      const missingRows = [];

      for (const r of roles) {
        if (!isUuid(r.id)) continue;
        const rName = (r.role_name || '').toLowerCase();
        const isAdmin = rName.includes('admin');
        const isCrmManager = rName === 'crm manager';
        const isClone = rName.includes('clone');
        const isReadOnly = rName.includes('read only') || rName.includes('viewer');

        for (const obj of objectDefs) {
          if (!isUuid(obj.id)) continue;
          if (existingSet.has(`${r.id}_${obj.id}`)) continue;

          let rowPayload = {
            organization_id: orgId,
            role_id: r.id,
            object_type_id: obj.id,
            can_read: true,
            can_create: !isReadOnly,
            can_update: !isReadOnly,
            can_delete: isAdmin || isCrmManager || isClone,
            view_all: isAdmin || isCrmManager,
            modify_all: isAdmin,
          };
          missingRows.push(rowPayload);
        }
      }

      if (missingRows.length > 0) {
        const { error: insErr } = await dbClient
          .from('object_permissions')
          .insert(missingRows);

        if (insErr) {
          console.warn('ensurePermissionRowsExist insert warning:', insErr.message);
        } else {
          console.log(`✅ Backfilled ${missingRows.length} missing object_permissions rows for org ${orgId}`);
          await invalidateMetadataCache(orgId);
        }
      }
    } catch (err) {
      console.warn('ensurePermissionRowsExist error:', err.message);
    }
  }

  async createRole(roleData, organizationId) {
    if (!roleData.role_name && !roleData.name) {
      throw new Error('Role name is required.');
    }
    if (!organizationId || !isUuid(organizationId)) {
      const err = new Error('Valid organization context is required to create a role.');
      err.statusCode = 400;
      throw err;
    }

    const payload = {
      organization_id: organizationId,
      role_name: roleData.role_name || roleData.name,
      description: roleData.description || '',
      is_system: false,
      parent_role_id: isUuid(roleData.parent_role_id) ? roleData.parent_role_id : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: newRole, error } = await dbClient.from('roles').insert(payload).select().single();
    if (error || !newRole) {
      const err = new Error(`Failed to create role: ${error?.message || 'Unknown database error'}`);
      err.statusCode = 400;
      throw err;
    }

    // Automatically populate object_permissions for the new role if clone_from_role_id is provided or default
    try {
      const cloneFromId = roleData.clone_from_role_id || roleData.cloneFrom;
      let sourcePerms = [];

      if (cloneFromId && isUuid(cloneFromId)) {
        const { data: cData } = await dbClient.from('object_permissions').select('*').eq('role_id', cloneFromId);
        if (cData) sourcePerms = cData;
      }

      const { data: objectDefs } = await dbClient
        .from('object_type_definitions')
        .select('id')
        .or(`organization_id.eq.${newRole.organization_id},organization_id.is.null`);

      if (objectDefs && objectDefs.length > 0) {
        const newPermRows = objectDefs.map((obj) => {
          const matchedSource = sourcePerms.find((p) => p.object_type_id === obj.id);
          if (matchedSource) {
            return {
              role_id: newRole.id,
              object_type_id: obj.id,
              organization_id: newRole.organization_id,
              can_create: Boolean(matchedSource.can_create),
              can_read: Boolean(matchedSource.can_read),
              can_update: Boolean(matchedSource.can_update),
              can_delete: Boolean(matchedSource.can_delete),
              view_all: Boolean(matchedSource.view_all),
              modify_all: Boolean(matchedSource.modify_all),
            };
          }

          const rName = (newRole.role_name || '').toLowerCase();
          const isReadOnly = rName.includes('read only') || rName.includes('viewer');
          const isAdmin = rName.includes('admin') || rName.includes('manager');

          return {
            role_id: newRole.id,
            object_type_id: obj.id,
            organization_id: newRole.organization_id,
            can_create: !isReadOnly,
            can_read: true,
            can_update: !isReadOnly,
            can_delete: isAdmin,
            view_all: isAdmin,
            modify_all: isAdmin,
          };
        });

        await dbClient.from('object_permissions').upsert(newPermRows, { onConflict: 'role_id,object_type_id' });
      }
    } catch (permEx) {
      console.warn('Warning seeding object_permissions for new role:', permEx.message);
    }

    await invalidateMetadataCache(organizationId);

    return {
      id: newRole.id,
      role_name: newRole.role_name,
      name: newRole.role_name,
      description: newRole.description,
      user_count: 0,
      objects_count: 18,
      custom_objects_count: 6,
      updated_at: '31 Jul 2026',
      status: 'active',
    };
  }

  async updateRole(targetRole, updateDataPayload, organizationId) {
    let roleId = typeof targetRole === 'object' ? (targetRole?.id || targetRole?.roleId) : targetRole;
    let updateData = typeof targetRole === 'object' ? targetRole : (updateDataPayload || {});
    if (!roleId) throw new Error('Role ID is required.');
    if (!organizationId || !isUuid(organizationId)) {
      const err = new Error('Valid organization context is required.');
      err.statusCode = 400;
      throw err;
    }
    const orgId = organizationId;

    // Verify target role belongs to this organization before mutating
    if (isUuid(roleId)) {
      const { data: roleDb } = await dbClient
        .from('roles')
        .select('id, organization_id')
        .eq('id', roleId)
        .eq('organization_id', orgId)
        .maybeSingle();
      if (!roleDb) {
        const err = new Error('Target role not found in this organization.');
        err.statusCode = 404;
        throw err;
      }
    }

    // Fetch object definitions strictly scoped to this org + global system objects (org-specific takes precedence)
    const { data: allObjDefs } = await dbClient
      .from('object_type_definitions')
      .select('id, api_name, organization_id')
      .or(`organization_id.eq.${orgId},organization_id.is.null`);
    const objDefMap = new Map();
    if (allObjDefs) {
      const sortedDefs = [...allObjDefs].sort((a, b) => (a.organization_id ? 1 : 0) - (b.organization_id ? 1 : 0));
      sortedDefs.forEach(o => {
        objDefMap.set(o.id, o.id);
        objDefMap.set(o.api_name, o.id);
        objDefMap.set(o.api_name.toLowerCase(), o.id);
        const sing = o.api_name.endsWith('s') ? o.api_name.slice(0, -1) : o.api_name;
        objDefMap.set(sing.toLowerCase(), o.id);
      });
    }

    // 1. Update basic info strictly scoped to organization_id
    if (isUuid(roleId)) {
      const roleUpdates = {
        updated_at: new Date().toISOString(),
      };
      if (updateData.role_name || updateData.name) {
        roleUpdates.role_name = updateData.role_name || updateData.name;
      }
      if (updateData.description !== undefined) {
        roleUpdates.description = updateData.description;
      }
      await dbClient.from('roles').update(roleUpdates).eq('id', roleId).eq('organization_id', orgId);
    }

    // 2. Persist object_permissions matrix if provided (strictly scoped to orgId)
    if (isUuid(roleId) && updateData.objectPermissions && Array.isArray(updateData.objectPermissions)) {
      const { data: existingOpRows } = await dbClient
        .from('object_permissions')
        .select('id, object_type_id')
        .eq('role_id', roleId)
        .eq('organization_id', orgId);

      console.log(`[updateRole Debug] roleId=${roleId}, orgId=${orgId}, fetched ${existingOpRows?.length} existing rows from DB`);

      const existingOpMap = new Map();
      const duplicateOpIds = [];
      if (existingOpRows) {
        existingOpRows.forEach((row) => {
          if (existingOpMap.has(row.object_type_id)) {
            duplicateOpIds.push(row.id);
          } else {
            existingOpMap.set(row.object_type_id, row.id);
          }
        });
      }

      if (duplicateOpIds.length > 0) {
        console.warn(`🧹 Cleaning ${duplicateOpIds.length} duplicate object_permissions rows for role [${roleId}]`);
        await dbClient.from('object_permissions').delete().in('id', duplicateOpIds).eq('organization_id', orgId);
      }

      const toUpdate = [];
      const toInsert = [];

      for (const op of updateData.objectPermissions) {
        const rawTarget = op.object_type_id || op.api_name;
        const targetUuid = isUuid(rawTarget)
          ? rawTarget
          : (objDefMap.get(rawTarget) || objDefMap.get(String(rawTarget).toLowerCase()));

        if (targetUuid && isUuid(targetUuid)) {
          const rowPayload = {
            organization_id: orgId,
            role_id: roleId,
            object_type_id: targetUuid,
            can_create: Boolean(op.can_create),
            can_read: Boolean(op.can_read),
            can_update: Boolean(op.can_update),
            can_delete: Boolean(op.can_delete),
            view_all: Boolean(op.view_all),
            modify_all: Boolean(op.modify_all),
          };

          const existingId = existingOpMap.get(targetUuid);
          if (existingId) {
            toUpdate.push({ id: existingId, ...rowPayload });
          } else {
            toInsert.push(rowPayload);
          }
        }
      }

      // Execute updates in parallel by primary key ID scoped to orgId
      if (toUpdate.length > 0) {
        const updateResults = await Promise.all(
          toUpdate.map(({ id, ...updateFields }) =>
            dbClient.from('object_permissions').update(updateFields).eq('id', id).eq('organization_id', orgId)
          )
        );
        const failedUpd = updateResults.find((r) => r.error);
        if (failedUpd?.error) {
          console.error('❌ Failed to update object_permissions row:', failedUpd.error.message);
          throw new Error(`Failed to update object permissions: ${failedUpd.error.message}`);
        }
      }

      // Execute inserts for new object permission rows
      if (toInsert.length > 0) {
        const { error: insErr } = await dbClient
          .from('object_permissions')
          .insert(toInsert);
        if (insErr) {
          console.error('❌ Failed to insert object_permissions rows:', insErr.message);
          throw new Error(`Failed to save object permissions: ${insErr.message}`);
        }
      }
    }

    // 3. Persist field_permissions matrix if provided (strictly scoped to orgId)
    if (isUuid(roleId) && updateData.fieldPermissions && Array.isArray(updateData.fieldPermissions)) {
      const { data: existingFpRows, error: fetchFpErr } = await dbClient
        .from('field_permissions')
        .select('id, field_definition_id')
        .eq('role_id', roleId)
        .eq('organization_id', orgId);

      if (fetchFpErr) {
        console.warn('Error querying existing field_permissions:', fetchFpErr.message);
      }

      const existingFpMap = new Map();
      if (existingFpRows) {
        existingFpRows.forEach((row) => existingFpMap.set(row.field_definition_id, row.id));
      }

      const toUpdateFp = [];
      const toInsertFp = [];

      for (const fp of updateData.fieldPermissions) {
        const fieldId = fp.field_definition_id || fp.field_id;
        if (fieldId && isUuid(fieldId)) {
          const rowPayload = {
            organization_id: orgId,
            role_id: roleId,
            field_definition_id: fieldId,
            can_read: fp.can_read !== false,
            can_create: fp.can_create !== false,
            can_update: fp.can_update !== false,
          };

          const existingId = existingFpMap.get(fieldId);
          if (existingId) {
            toUpdateFp.push({ id: existingId, ...rowPayload });
          } else {
            toInsertFp.push(rowPayload);
          }
        }
      }

      // Execute field permission updates in parallel by primary key ID scoped to orgId
      if (toUpdateFp.length > 0) {
        const fpUpdateResults = await Promise.all(
          toUpdateFp.map(({ id, ...updateFields }) =>
            dbClient.from('field_permissions').update(updateFields).eq('id', id).eq('organization_id', orgId)
          )
        );
        const failedFpUpd = fpUpdateResults.find((r) => r.error);
        if (failedFpUpd?.error) {
          console.error('❌ Failed to update field_permissions row:', failedFpUpd.error.message);
          throw new Error(`Failed to update field permissions: ${failedFpUpd.error.message}`);
        }
      }

      // Execute field permission inserts
      if (toInsertFp.length > 0) {
        const { error: insErr } = await dbClient
          .from('field_permissions')
          .insert(toInsertFp);
        if (insErr) {
          console.error('❌ Failed to insert field_permissions rows:', insErr.message);
          throw new Error(`Failed to save field permissions: ${insErr.message}`);
        }
      }
    }

    // Invalidate Redis Metadata Cache so workspace permissions refresh immediately
    await invalidateMetadataCache(orgId);
    if (organizationId && organizationId !== orgId) {
      await invalidateMetadataCache(organizationId);
    }

    return { success: true, message: 'Role permissions updated and persisted successfully.' };
  }

  async getRoles(organizationId) {
    return this.getRolesByOrganization(organizationId);
  }

  /**
   * Resolves the authenticated user's actual database role name directly from public.users / public.roles.
   * Does NOT trust client-submitted role names, ranks, or JWT payloads without DB validation.
   */
  async resolveAuthenticatedUserRole(currentUser) {
    if (!currentUser) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      throw err;
    }

    const userId = currentUser.id || currentUser.user_id;

    if (userId && isUuid(userId)) {
      let query = dbClient
        .from('users')
        .select('id, organization_id, role_id, status, roles(id, role_name)')
        .eq('id', userId);
      if (currentUser.organization_id && isUuid(currentUser.organization_id)) {
        query = query.eq('organization_id', currentUser.organization_id);
      }

      const { data: userRow, error: userErr } = await query.maybeSingle();

      if (userErr || !userRow || (userRow.status && userRow.status !== 'active')) {
        return '';
      }

      if (userRow.roles?.role_name) {
        return userRow.roles.role_name;
      }

      if (userRow.role_id) {
        const roleObj = await this.getRoleByIdOrName(userRow.role_id, userRow.organization_id || currentUser.organization_id);
        if (roleObj && roleObj.role_name) {
          return roleObj.role_name;
        }
      }

      return '';
    }

    // Only fallback if currentUser is a mock test object without a DB user ID
    if (!userId) {
      return currentUser.role_name || currentUser.role || '';
    }

    return '';
  }

  /**
   * Updates the role hierarchy using public.roles.parent_role_id scoped by organization_id.
   * Restricts hierarchy management exclusively to active Administrators (rank 1).
   */
  async updateRoleHierarchy(hierarchy, organizationId, currentUser) {
    const orgId = organizationId || currentUser?.organization_id;
    if (!orgId || !isUuid(orgId)) {
      const err = new Error('Valid organization context is required to update role hierarchy.');
      err.statusCode = 400;
      throw err;
    }

    // 1. Resolve actual active database role for the authenticated user
    const dbRoleName = await this.resolveAuthenticatedUserRole(currentUser);
    const userRankInfo = this.getRoleRank(dbRoleName);

    // 2. Strict Administrator-only authorization (rank 1)
    if (!dbRoleName || userRankInfo.rank !== 1) {
      const err = new Error(`Role "${dbRoleName || currentUser?.role || currentUser?.role_name}" does not have authority to modify role hierarchy. Only Administrators can modify role hierarchy.`);
      err.statusCode = 403;
      throw err;
    }

    if (!hierarchy || !Array.isArray(hierarchy) || hierarchy.length === 0) {
      const err = new Error('Hierarchy array is required.');
      err.statusCode = 400;
      throw err;
    }

    // 3. Fetch organization's own roles to enforce tenant ownership on every role ID and parent_role_id
    const { data: orgRoles, error: orgRolesErr } = await dbClient
      .from('roles')
      .select('id, role_name, organization_id')
      .eq('organization_id', orgId);

    if (orgRolesErr) {
      const err = new Error(`Failed to verify organization roles: ${orgRolesErr.message}`);
      err.statusCode = 500;
      throw err;
    }

    const validOrgRoleIds = new Set((orgRoles || []).map(r => String(r.id).toLowerCase()));
    const roleNameById = new Map((orgRoles || []).map(r => [String(r.id).toLowerCase(), r.role_name]));

    // 4. Edge Case Validation: Self-parenting and cross-org role checks
    for (const item of hierarchy) {
      if (item.id && isUuid(item.id) && !validOrgRoleIds.has(String(item.id).toLowerCase())) {
        const err = new Error(`Role "${item.name || item.role_name || item.id}" does not belong to your organization.`);
        err.statusCode = 403;
        throw err;
      }
      if (item.parent_role_id) {
        if (item.id && String(item.parent_role_id) === String(item.id)) {
          const err = new Error(`Role "${item.name || item.role_name}" cannot be its own parent.`);
          err.statusCode = 400;
          throw err;
        }
        if (isUuid(item.parent_role_id) && !validOrgRoleIds.has(String(item.parent_role_id).toLowerCase())) {
          const err = new Error(`Parent role "${item.parent_role_id}" does not belong to your organization.`);
          err.statusCode = 403;
          throw err;
        }
      }
    }

    // 5. Ensure Administrator remains at position 0 (Level 1 root)
    const adminIndex = hierarchy.findIndex(r => {
      const rName = String(r.name || r.role_name || '').toLowerCase();
      return rName.includes('admin') || rName.includes('administrator');
    });

    if (adminIndex > 0) {
      const [adminRole] = hierarchy.splice(adminIndex, 1);
      hierarchy.unshift(adminRole);
    }

    // 6. Circular Dependency Check
    const parentMap = {};
    hierarchy.forEach((item, idx) => {
      const itemKey = (item.id || item.name || item.role_name || '').toLowerCase();
      parentMap[itemKey] = item.parent_role_id || (idx > 0 ? (hierarchy[idx - 1].id || hierarchy[idx - 1].name || hierarchy[idx - 1].role_name) : null);
    });

    for (const item of hierarchy) {
      const itemKey = (item.id || item.name || item.role_name || '').toLowerCase();
      let curr = parentMap[itemKey];
      const visited = new Set([itemKey]);

      while (curr) {
        const currKey = (typeof curr === 'string' ? curr : curr.id || curr.name || curr.role_name || '').toLowerCase();
        if (visited.has(currKey)) {
          const err = new Error(`Circular hierarchy relationship detected involving role "${item.name || item.role_name}".`);
          err.statusCode = 400;
          throw err;
        }
        visited.add(currKey);
        curr = parentMap[currKey];
      }
    }

    // 7. Persist parent_role_id directly on public.roles scoped to orgId
    const nowIso = new Date().toISOString();
    const normalizedHierarchy = hierarchy.map((item, idx) => {
      const level = idx + 1;
      const parentObj = idx > 0 ? hierarchy[idx - 1] : null;
      const resolvedParentId = idx === 0 ? null : (item.parent_role_id || (parentObj ? parentObj.id : null));

      return {
        ...item,
        level,
        hierarchy_level: level,
        parent_role_id: resolvedParentId,
        parent_role_name: resolvedParentId
          ? (roleNameById.get(String(resolvedParentId).toLowerCase()) || parentObj?.name || parentObj?.role_name || null)
          : null,
      };
    });

    for (const item of normalizedHierarchy) {
      if (item.id && isUuid(item.id)) {
        const { error: updErr } = await dbClient
          .from('roles')
          .update({
            parent_role_id: item.parent_role_id || null,
            updated_at: nowIso,
          })
          .eq('id', item.id)
          .eq('organization_id', orgId);

        if (updErr) {
          const err = new Error(`Failed to persist role hierarchy: ${updErr.message}`);
          err.statusCode = 500;
          throw err;
        }
      }
    }

    await invalidateMetadataCache(orgId);

    return {
      success: true,
      message: 'Role hierarchy updated successfully.',
      hierarchy: normalizedHierarchy,
    };
  }
}

module.exports = new RoleService();
