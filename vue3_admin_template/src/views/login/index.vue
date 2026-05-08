<template>
  <div class="login_container">
    <el-row>
      <el-col :span="12" :xs="0"></el-col>
      <el-col :span="12" :xs="24">
        <!-- 登录的表单 -->
        <el-form
          class="login_form"
          :model="activeLoginType === 'account' ? loginForm : phoneLoginForm"
          :rules="rules"
          ref="loginForms"
        >
          <h1>Hello</h1>
          <h2>欢迎来到RBAC权限控制系统</h2>

          <el-tabs v-model="activeLoginType" class="login_tabs" stretch>
            <el-tab-pane label="账号登录" name="account">
              <el-form-item prop="username">
                <el-input :prefix-icon="User" v-model="loginForm.username" />
              </el-form-item>
              <el-form-item prop="password">
                <el-input
                  type="password"
                  :prefix-icon="Lock"
                  v-model="loginForm.password"
                  show-password
                />
              </el-form-item>
            </el-tab-pane>

            <el-tab-pane label="手机号登录" name="phone">
              <el-form-item prop="phone">
                <el-input
                  :prefix-icon="Iphone"
                  v-model="phoneLoginForm.phone"
                  placeholder="请输入手机号"
                  autocomplete="tel"
                >
                  <template #append>
                    <el-button
                      :loading="smsSending"
                      :disabled="smsSending || smsCountdown > 0"
                      @click="sendSmsCode"
                    >
                      {{ smsCountdown > 0 ? `${smsCountdown}s` : '获取验证码' }}
                    </el-button>
                  </template>
                </el-input>
              </el-form-item>
              <el-form-item prop="code">
                <el-input
                  :prefix-icon="Lock"
                  v-model="phoneLoginForm.code"
                  placeholder="请输入验证码"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                />
              </el-form-item>
            </el-tab-pane>
          </el-tabs>

          <el-form-item>
            <el-button
              :loading="loading"
              class="login_btn"
              type="primary"
              size="default"
              @click="login"
            >
              登录
            </el-button>
          </el-form-item>
          <div class="to_register">
            <span>还没有账号？</span>
            <el-link type="primary" @click="goRegister">注册账号</el-link>
          </div>
        </el-form>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { User, Lock, Iphone } from '@element-plus/icons-vue'
import { computed, onUnmounted, reactive, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElNotification, ElMessage } from 'element-plus'
//引入获取当前时间的函数
import { getTime } from '../../utils/time'
//引入用户相关的小仓库
import useUserStore from '../../store/modules/user'
import { reqSendLoginSmsCode } from '../../api/user'
let useStore = useUserStore()
//获取el-form组件
let loginForms = ref()
//获取路由器
let $router = useRouter()
//路由对象
let $route = useRoute()
//定义变量控制按钮加载效果
let loading = ref(false)
//收集账号与密码的数据
let loginForm = reactive({ username: 'zhangsan', password: '111111' })
let phoneLoginForm = reactive({ phone: '', code: '' })
let activeLoginType = ref<'account' | 'phone'>('account')
let smsSending = ref(false)
let smsCountdown = ref(0)
let smsTimer: number | null = null

const goRegister = () => $router.push({ path: '/register' })
//登录按钮回调
const login = async () => {
  //保证全部表单相校验通过再发请求
  await loginForms.value.validate()
  //加载效果:开始加载
  loading.value = true
  //点击登录按钮以后干什么?
  //通知仓库发登录请求
  //请求成功->首页展示数据的地方
  //请求失败->弹出登录失败信息
  try {
    const payload =
      activeLoginType.value === 'phone'
        ? { loginType: 'phoneCode', phone: phoneLoginForm.phone, code: phoneLoginForm.code, password: '' }
        : { loginType: 'account', username: loginForm.username, password: loginForm.password }
    //保证登录成功
    await useStore.userLogin(payload as any)
    //编程式导航跳转到展示数据首页
    //判断登录的时候,路由路径当中是否有query参数，如果有就往query参数跳转，没有跳转到首页
    // let redirect: any = $route.query.redirect
    // $router.push({ path: redirect || '/' })
    $router.push({ path: '/' })
    //登录成功提示信息
    ElNotification({
      type: 'success',
      message: '欢迎回来',
      title: `HI,${getTime()}好`,
    })
    //登录成功加载效果也消失
    loading.value = false
  } catch (error) {
    //登录失败加载效果消息
    loading.value = false
    //登录失败的提示信息
    ElNotification({
      type: 'error',
      message: (error as Error).message,
    })
  }
}

//自定义校验规则函数
// 账号校验：至少5位，只允许 字母、数字、下划线、短横线、点（常见用户名规则）
const validatorUserName = (rule: any, value: any, callback: any) => {
  //rule:即为校验规则对象
  //value:即为表单元素文本内容
  //函数:如果符合条件callBack放行通过即为
  //如果不符合条件callBack方法,注入错误提示信息
  if (!value) {
    callback(new Error('请输入账号'))
    return
  }
  if (value.length < 4) {
    callback(new Error('账号长度至少4位'))
    return
  }
  // 正则：只允许 英文字母、数字、下划线、短横线、点
  const reg = /^[a-zA-Z0-9._-]+$/
  if (!reg.test(value)) {
    callback(new Error('账号只能包含字母、数字、下划线、短横线或点'))
    return
  }
  // 额外：不允许全是数字（可选，根据需求）
  // if (/^\d+$/.test(value)) {
  //   callback(new Error('账号不能全是数字'))
  //   return
  // }
  callback() // 通过
}

const validatorPhone = (rule: any, value: any, callback: any) => {
  if (activeLoginType.value !== 'phone') return callback()
  const v = String(value || '').trim()
  if (!v) return callback(new Error('请输入手机号'))
  // 简单校验：11位中国大陆手机号
  const reg = /^1\d{10}$/
  if (!reg.test(v)) return callback(new Error('手机号格式不正确'))
  callback()
}

// 密码校验：至少6位，只允许 字母、数字、常见符号（!@#$%^&*等）
const validatorPassword = (rule: any, value: any, callback: any) => {
  if (activeLoginType.value !== 'account') return callback()
  if (!value) {
    callback(new Error('请输入密码'))
    return
  }
  if (value.length < 6) {
    callback(new Error('密码长度至少6位'))
    return
  }
  // 正则：允许字母、数字、常见特殊字符
  const reg = /^[a-zA-Z0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]+$/
  if (!reg.test(value)) {
    callback(new Error('密码只能包含字母、数字和常见特殊字符'))
    return
  }
  callback() // 通过
}

const validatorSmsCode = (rule: any, value: any, callback: any) => {
  if (activeLoginType.value !== 'phone') return callback()
  const v = String(value || '').trim()
  if (!v) return callback(new Error('请输入验证码'))
  const reg = /^\d{4,6}$/
  if (!reg.test(v)) return callback(new Error('验证码格式不正确'))
  callback()
}

const rules = computed(() => {
  if (activeLoginType.value === 'phone') {
    return {
      phone: [{ trigger: ['blur', 'change'], validator: validatorPhone }],
      code: [{ trigger: ['blur', 'change'], validator: validatorSmsCode }],
    }
  }
  return {
    username: [
      { required: true, message: '请输入账号', trigger: 'blur' },
      { trigger: ['blur', 'change'], validator: validatorUserName },
    ],
    password: [
      { required: true, message: '请输入密码', trigger: 'blur' },
      { trigger: ['blur', 'change'], validator: validatorPassword },
    ],
  }
})

const cleanupTimer = () => {
  if (smsTimer != null) {
    window.clearInterval(smsTimer)
    smsTimer = null
  }
}

onUnmounted(() => cleanupTimer())

const sendSmsCode = async () => {
  if (smsSending.value || smsCountdown.value > 0) return
  // 只校验手机号字段
  await loginForms.value.validateField('phone')
  smsSending.value = true
  try {
    const phone = String(phoneLoginForm.phone || '').trim()
    const result = await reqSendLoginSmsCode(phone)
    const seconds = Math.max(1, Number(result?.data?.expiresIn || 300))
    smsCountdown.value = 60
    cleanupTimer()
    smsTimer = window.setInterval(() => {
      smsCountdown.value = Math.max(0, smsCountdown.value - 1)
      if (smsCountdown.value <= 0) cleanupTimer()
    }, 1000)
    ElMessage.success(`验证码已发送（有效期 ${seconds}s）`)
  } finally {
    smsSending.value = false
  }
}
</script>

<style scoped lang="scss">
.login_container {
  width: 100%;
  height: 100vh;
  background: url('@/assets/images/background.jpg') no-repeat;
  background-size: cover;

  .login_form {
    position: relative;
    width: 80%;
    top: 30vh;
    background: url('@/assets/images/login_form.png') no-repeat;
    background-size: cover;
    padding: 40px;

    h1 {
      color: white;
      font-size: 40px;
    }

    h2 {
      font-size: 20px;
      color: white;
      margin: 20px 0px;
    }

    .login_btn {
      width: 100%;
    }

    .login_tabs {
      margin-bottom: 6px;
    }

    .to_register {
      display: flex;
      justify-content: center;
      gap: 8px;
      margin-top: 10px;
      color: rgba(255, 255, 255, 0.85);
    }
  }
}
</style>
