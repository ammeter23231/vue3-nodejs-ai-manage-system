//查询数据库方法
const fs = require('fs')
const path = require('path')
const getConnection = require('./db')

// 用户登录
const userLogin = async (username, password) => {
    let connection = null
    try {
        connection = await getConnection()
        console.log("select * from user where username=? and password =?", [username, password])
        const [rows] = await connection.query("select * from user where username=? and password =?", [username, password])
        return rows
    } finally {
        if (connection) {
            connection.release()
        }
    }
};

// 手机号登录
const userLoginByPhone = async (phone, password) => {
    let connection = null
    try {
        connection = await getConnection()
        const trimmedPhone = String(phone || '').trim()
        console.log("select * from user where phone=? and password =?", [trimmedPhone, password])
        const [rows] = await connection.query(
            "select * from user where phone=? and password =?",
            [trimmedPhone, password]
        )
        return rows
    } finally {
        if (connection) {
            connection.release()
        }
    }
};

// 根据手机号查询用户（用于短信验证码登录）
const getUserByPhone = async (phone) => {
    let connection = null
    try {
        connection = await getConnection()
        const trimmedPhone = String(phone || '').trim()
        const [rows] = await connection.query(
            "select * from user where phone=? limit 1",
            [trimmedPhone]
        )
        return rows
    } finally {
        if (connection) {
            connection.release()
        }
    }
}

const getOrCreateRoleIdByName = async (connection, roleName) => {
    const trimmedRoleName = String(roleName || '').trim()
    if (!trimmedRoleName) return null

    const [rows] = await connection.query(
        'SELECT role_id FROM role WHERE role_name = ? LIMIT 1',
        [trimmedRoleName]
    )
    if (rows && rows.length > 0) {
        return rows[0].role_id
    }

    const role_id = Date.now()
    await connection.query(
        'INSERT INTO role (role_id, role_name, remark) VALUES (?,?,?)',
        [role_id, trimmedRoleName, trimmedRoleName]
    )
    return role_id
}

// 注册：创建用户并分配默认角色（默认：游客）
const registerUser = async ({ username, password, name, phone, avatar, defaultRoleId, defaultRoleName }) => {
    let connection = null
    try {
        connection = await getConnection()

        const trimmedUsername = String(username || '').trim()
        const trimmedPassword = String(password || '').trim()
        const finalName = String(name || trimmedUsername).trim()
        const finalPhone = phone == null ? null : String(phone).trim()
        const finalAvatar = avatar == null ? null : String(avatar).trim()

        if (!trimmedUsername || !trimmedPassword) {
            const err = new Error('用户名和密码不能为空')
            err.code = 'VALIDATION_ERROR'
            throw err
        }

        // 1) 用户名是否已存在
        const [existRows] = await connection.query('SELECT id FROM user WHERE username = ? LIMIT 1', [trimmedUsername])
        if (existRows && existRows.length > 0) {
            const err = new Error('用户名已存在')
            err.code = 'DUPLICATE_USERNAME'
            throw err
        }

        // 2) 创建用户 + 角色分配（事务）
        await connection.beginTransaction()
        const user_id = Date.now()
        const [insertResult] = await connection.query(
            'INSERT INTO user (user_id, username, password, name, phone, avatar) VALUES (?,?,?,?,?,?)',
            [user_id, trimmedUsername, trimmedPassword, finalName, finalPhone || null, finalAvatar || null]
        )

        // 默认给新注册用户分配「游客」角色（不配置任何 role_menu，则 routes/buttons 为空，仅展示常量路由）
        let roleIdToAssign = defaultRoleId != null ? Number(defaultRoleId) : null
        if (!roleIdToAssign) {
            const roleName = defaultRoleName || '游客'
            roleIdToAssign = await getOrCreateRoleIdByName(connection, roleName)
        }
        if (!roleIdToAssign) {
            // 兜底：若无法创建/查询角色，则不给任何角色（让权限为空）
            // 注意：getUserPermissions 里 roleIds/roles 为空不影响前端常量路由
            roleIdToAssign = null
        }

        if (roleIdToAssign != null) {
            await connection.query(
                'INSERT INTO user_role (user_id, role_id) VALUES (?,?)',
                [user_id, roleIdToAssign]
            )
        }

        await connection.commit()
        return { user_id, id: insertResult.insertId }
    } catch (error) {
        if (connection) {
            try { await connection.rollback() } catch { }
        }
        throw error
    } finally {
        if (connection) {
            connection.release()
        }
    }
}

const DEFAULT_AVATAR_PATH = '/static/img/userDefaultAvatar/defaultAvatar.svg'
const DEFAULT_AVATAR_API_PATH = '/api/static/img/userDefaultAvatar/defaultAvatar.svg'
const STATIC_DIR = path.join(__dirname, '..', 'static')

const isMisplacedDefaultAvatar = (avatarPath) => {
    if (typeof avatarPath !== 'string') return false
    const normalized = avatarPath.trim().toLowerCase()
    return normalized.includes('/img/sph/') && normalized.endsWith('/defaultavatar.jpg')
}

const toApiStaticPath = (avatarPath) => {
    if (typeof avatarPath !== 'string') return DEFAULT_AVATAR_API_PATH
    if (avatarPath.startsWith('/api/static/')) return avatarPath
    if (avatarPath.startsWith('/static/')) return avatarPath.replace('/static/', '/api/static/')
    return avatarPath
}

const getAvatarOrDefault = (avatar) => {
    if (typeof avatar !== 'string') return DEFAULT_AVATAR_API_PATH
    const trimmedAvatar = avatar.trim()
    if (!trimmedAvatar) return DEFAULT_AVATAR_API_PATH

    // 兼容历史数据：先统一成 /static 用于本地文件校验
    const normalizedAvatarPath = trimmedAvatar.startsWith('/api/static/')
        ? trimmedAvatar.replace('/api/static/', '/static/')
        : trimmedAvatar

    // 历史误用路径纠偏：defaultAvatar.jpg 应该固定指向 userDefaultAvatar 目录
    if (isMisplacedDefaultAvatar(normalizedAvatarPath)) {
        return DEFAULT_AVATAR_API_PATH
    }

    // 对本地静态资源做存在性校验，不存在则兜底默认头像
    if (normalizedAvatarPath.startsWith('/static/')) {
        const relativePath = normalizedAvatarPath.replace('/static/', '')
        const absolutePath = path.join(STATIC_DIR, ...relativePath.split('/'))
        if (!fs.existsSync(absolutePath)) {
            return DEFAULT_AVATAR_API_PATH
        }
    }

    return toApiStaticPath(normalizedAvatarPath)
}

// 获取用户权限信息
const getUserPermissions = async (userId) => {
    let connection = null
    try {
        connection = await getConnection()

        // 1. 通过 id 查询用户基本信息，获取 user_id
        const [userRows] = await connection.query("SELECT user_id, username, name, avatar FROM user WHERE id = ?", [userId])
        if (userRows.length === 0) {
            return null
        }
        const userInfo = userRows[0]
        const businessUserId = userInfo.user_id  // 获取业务主键 user_id

        // 2. 查询用户的角色名称（使用 user_id）
        const [roleRows] = await connection.query(`
            SELECT r.role_name, r.role_id
            FROM role r
            INNER JOIN user_role ur ON r.role_id = ur.role_id
            WHERE ur.user_id = ?
        `, [businessUserId])
        const roles = roleRows.map(row => row.role_name)
        const roleIds = roleRows.map(row => row.role_id) // 新增：提取角色ID列表

        // 3. 查询用户的菜单权限（使用 user_id）
        const [menuRows] = await connection.query(`
            SELECT DISTINCT m.code, m.type
            FROM menu m
            INNER JOIN role_menu rm ON m.menu_id = rm.menu_id
            INNER JOIN user_role ur ON rm.role_id = ur.role_id
            WHERE ur.user_id = ?
            AND m.type IN (1, 2)
            AND m.code != ''
        `, [businessUserId])

        // 分离路由和按钮权限
        const routes = []
        const buttons = []
        menuRows.forEach(menu => {
            if (menu.type === 1) {
                // type=1 是菜单/路由
                routes.push(menu.code)
            } else if (menu.type === 2 && menu.code.startsWith('btn.')) {
                // type=2 是按钮
                buttons.push(menu.code)
            }
        })

        return {
            businessUserId,
            routes,
            buttons,
            roles,
            roleIds, // 新增：返回角色ID数组
            name: userInfo.username,
            avatar: getAvatarOrDefault(userInfo.avatar)
        }
    } finally {
        if (connection) {
            connection.release()
        }
    }
}

// 更新当前登录用户头像
const updateCurrentUserAvatar = async (userId, avatar) => {
    let connection = null
    try {
        connection = await getConnection()
        const finalAvatar = getAvatarOrDefault(avatar)
        const [result] = await connection.query(
            'UPDATE user SET avatar = ? WHERE id = ?',
            [finalAvatar, userId]
        )
        return {
            affectedRows: result.affectedRows,
            avatar: finalAvatar
        }
    } finally {
        if (connection) {
            connection.release()
        }
    }
}

// 分页查询属性列表
const attrList = async (page = 1, limit = 10) => {
    let connection = null
    try {
        connection = await getConnection()

        // 计算偏移量
        const offset = (page - 1) * limit

        // 查询总记录数
        const [countRows] = await connection.query("SELECT COUNT(*) as total FROM attr")
        const total = countRows[0].total

        // 查询当前页数据
        const [dataRows] = await connection.query("SELECT * FROM attr LIMIT ? OFFSET ?", [limit, offset])

        return {
            data: dataRows,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit)
        }
    } finally {
        if (connection) {
            connection.release()
        }
    }
}

module.exports = {
    userLogin,
    userLoginByPhone,
    getUserByPhone,
    registerUser,
    getUserPermissions,
    updateCurrentUserAvatar,
    attrList
}
