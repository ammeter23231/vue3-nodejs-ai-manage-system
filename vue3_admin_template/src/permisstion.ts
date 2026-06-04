//路由鉴权:鉴权,项目当中路由能不能被的权限的设置(某一个路由什么条件下可以访问、什么条件下不可以访问)
import router from '@/router'
import setting from './setting'
//@ts-expect-error
import nprogress from 'nprogress'
//引入进度条样式
import 'nprogress/nprogress.css'
nprogress.configure({ showSpinner: false })
//获取用户相关的小仓库内部token数据,去判断用户是否登录成功
import useUserStore from './store/modules/user'
import pinia from './store'
const userStore = useUserStore(pinia)
//全局守卫:项目当中任意路由切换都会触发的钩子
//全局前置守卫
router.beforeEach(async (to: any, from: any, next: any) => {
  document.title = `${setting.title} - ${to.meta.title}`
  // to:你将要访问那个路由
  // from:你从来个路由而来
  // next:路由的放行函数
  nprogress.start()
  // 获取token,去判断用户登录、还是未登录
  const token = userStore.token
  // 获取用户名字
  const username = userStore.username
  //用户登录判断
  if (token) {
    // 登录成功，若再次访问login会跳转到首页
    if (to.path == '/login' || to.path == '/register') {
      next({ path: '/' })
    } else {
      // 若执行到这里，说明访问的是除了/login之外的其他六个路由
      if (username) {
        next() // 若执行到这里，说明用户之前有登陆过（对于之前登陆过的用户会将其username存到pinia中），放行
      } else {
        // 刷新后 pinia 丢失了用户信息，重新发请求获取
        // 如果没有用户信息，在守卫这里发请求获取到了用户信息再放行
        try {
          //获取用户信息
          console.log('刷新前路由表:', router.getRoutes().map(r => r.path))
          await userStore.userInfo()
          // 放行
          // 万一在异步路由内刷新,有可能获取到用户信息、异步路由还没有加载完毕,出现空白的效果
          next({ ...to })
          // console.log('注册后路由表:', router.getRoutes().map(r => r.path))
          // console.log('当前要访问:', to.path)
          // next()
        } catch (error) {
          //token过期:获取不到用户信息了
          //用户手动修改本地存储token
          //退出登录->用户相关的数据清空
          await userStore.userLogout()
          next({ path: '/login', query: { redirect: to.path } })
        }
      }
    }
  } else {
    //用户未登录判断
    if (to.path == '/login' || to.path == '/register') {
      next()
    } else {
      next({ path: '/login', query: { redirect: to.path } })
    }
  }
})
//全局后置守卫
router.afterEach(() => {
  nprogress.done()
})

//第一个问题:任意路由切换实现进度条业务 ---nprogress
//第二个问题:路由鉴权(路由组件访问权限的设置)
//全部路由组件:登录|404|任意路由|首页|数据大屏|权限管理(三个子路由)|商品管理(四个子路由)

//用户未登录:可以访问login,其余六个路由不能访问(指向login)
//用户登录成功:不可以访问login[指向首页],其余的路由可以访问

