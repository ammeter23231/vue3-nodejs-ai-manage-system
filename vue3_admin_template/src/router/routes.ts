//对外暴露配置路由(常量路由):全部用户都可以访问到的路由
export const constantRoute = [
  {
    //登录
    path: '/login',
    component: () => import('@/views/login/index.vue'),
    name: 'login',
    meta: {
      title: '登录', //菜单标题
      hidden: true, //代表路由标题在菜单中是否隐藏  true:隐藏 false:不隐藏
      icon: 'Promotion', //菜单文字左侧的图标,支持element-plus全部图标
    },
  },
  {
    //注册
    path: '/register',
    component: () => import('@/views/register/index.vue'),
    name: 'register',
    meta: {
      title: '注册',
      hidden: true,
      icon: 'User',
    },
  },
  // 成功登录以后展示的组件以及路由
  {
    //登录成功以后展示数据的路由
    path: '/',
    component: () => import('@/layout/index.vue'),
    name: 'layout',
    meta: {
      title: '',
      hidden: false,
      icon: '',
    },
    redirect: '/home',
    children: [
      {
        path: '/home',
        component: () => import('@/views/home/index.vue'),
        meta: {
          title: '首页',
          hidden: false,
          icon: 'HomeFilled',
        },
      },
      {
        path: '/profile',
        component: () => import('@/views/profile/index.vue'),
        name: 'Profile',
        meta: {
          title: '个人资料',
          hidden: true,
          icon: 'User',
        },
      },
    ],
  },
  {
    //404
    path: '/404',
    component: () => import('@/views/404/index.vue'),
    name: '404',
    meta: {
      title: '404',
      hidden: true,
      icon: 'DocumentDelete',
    },
  },
  // 数据大屏被单独展示在了一个路由
  {
    path: '/screen',
    component: () => import('@/views/screen/index.vue'),
    name: 'Screen',
    meta: {
      hidden: false,
      title: '数据大屏',
      icon: 'Platform',
    },
  },
]

// 异步路由
export const asnycRoute = [
  // 以下紫色大括号内都是权限管理部分的路由
  {
    path: '/acl',
    component: () => import('@/layout/index.vue'),
    name: 'Acl',
    meta: {
      title: '权限管理',
      icon: 'Lock',
    },
    redirect: '/acl/user',
    children: [
      {
        path: '/acl/user',
        component: () => import('@/views/acl/user/index.vue'),
        name: 'User',
        meta: {
          title: '用户管理',
          icon: 'User',
        },
      },
      {
        path: '/acl/role',
        component: () => import('@/views/acl/role/index.vue'),
        name: 'Role',
        meta: {
          title: '职位分权',
          icon: 'UserFilled',
        },
      },
      {
        path: '/acl/permission',
        component: () => import('@/views/acl/permission/index.vue'),
        name: 'Permission',
        meta: {
          title: '菜单管理',
          icon: 'Monitor',
        },
      },
      {
        path: '/acl/security',
        component: () => import('@/views/security/SecurityLayout.vue'),
        name: 'AccountSecurity',
        redirect: '/acl/security/overview',
        meta: {
          title: '账号安全',
          icon: 'Key',
        },
        children: [
          {
            path: '/acl/security/overview',
            name: 'SecurityOverview',
            component: () => import('@/views/security/SecurityOverview.vue'),
            meta: {
              title: '安全概览',
              icon: 'DataBoard',
            },
          },
          {
            path: '/acl/security/risk-log',
            name: 'RiskEventLog',
            component: () => import('@/views/security/RiskEventLog.vue'),
            meta: {
              title: '风险事件日志',
              icon: 'Warning',
            },
          },
          {
            path: '/acl/security/login-history',
            name: 'LoginHistory',
            component: () => import('@/views/security/LoginHistory.vue'),
            meta: {
              title: '登录历史',
              icon: 'Clock',
            },
          },
          {
            path: '/acl/security/settings',
            name: 'SecuritySettings',
            component: () => import('@/views/security/SecuritySettings.vue'),
            meta: {
              title: '安全设置',
              icon: 'Setting',
            },
          },
          {
            path: '/acl/security/admin-monitor',
            name: 'AdminSecurityMonitor',
            component: () => import('@/views/security/AdminSecurityMonitor.vue'),
            meta: {
              title: '管理员安全监控',
              icon: 'View',
            },
          },
        ],
      },
    ],
  },
  // 以下紫色大括号内都是商品管理部分的路由
  {
    path: '/product',
    component: () => import('@/layout/index.vue'),
    name: 'Product',
    meta: {
      title: '商品管理',
      icon: 'Goods',
    },
    redirect: '/product/trademark',
    children: [
      {
        path: '/product/trademark',
        component: () => import('@/views/product/trademark/index.vue'),
        name: 'Trademark',
        meta: {
          title: '品牌管理',
          icon: 'ShoppingCartFull',
        },
      },
      {
        path: '/product/attr',
        component: () => import('@/views/product/attr/index.vue'),
        name: 'Attr',
        meta: {
          title: '属性管理',
          icon: 'ChromeFilled',
        },
      },
      {
        path: '/product/spu',
        component: () => import('@/views/product/spu/index.vue'),
        name: 'Spu',
        meta: {
          title: 'SPU管理',
          icon: 'Calendar',
        },
      },
      {
        path: '/product/sku',
        component: () => import('@/views/product/sku/index.vue'),
        name: 'Sku',
        meta: {
          title: 'SKU管理',
          icon: 'Orange',
        },
      },
    ],
  },
]

//任意路由
export const anyRoute = {
  //任意路由
  path: '/:pathMatch(.*)*', // :pathMatch是一个动态路由参数名，用于接收并存储用户访问的未匹配路径值，
  // 通过route.params.pathMatch 获取，名字可以自定义。
  redirect: '/404',
  name: 'Any',
  meta: {
    title: '任意路由',
    hidden: true,
    icon: 'DataLine',
  },
}
