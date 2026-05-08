<template>
  <div class="register_container">
    <el-row>
      <el-col :span="12" :xs="0"></el-col>
      <el-col :span="12" :xs="24">
        <el-form
          class="register_form"
          :model="registerForm"
          :rules="rules"
          ref="registerForms"
        >
          <h1>Hello</h1>
          <h2>创建你的账号</h2>
          <el-form-item prop="phone">
            <el-input
              :prefix-icon="Iphone"
              v-model="registerForm.phone"
              autocomplete="tel"
              placeholder="手机号"
            />
          </el-form-item>
          <el-form-item prop="username">
            <el-input
              :prefix-icon="User"
              v-model="registerForm.username"
              autocomplete="username"
            />
          </el-form-item>
          <el-form-item prop="password">
            <el-input
              type="password"
              :prefix-icon="Lock"
              v-model="registerForm.password"
              show-password
              autocomplete="new-password"
            />
          </el-form-item>
          <el-form-item prop="confirmPassword">
            <el-input
              type="password"
              :prefix-icon="Lock"
              v-model="registerForm.confirmPassword"
              show-password
              autocomplete="new-password"
              placeholder="确认密码"
            />
          </el-form-item>
          <el-form-item>
            <el-button
              :loading="loading"
              class="register_btn"
              type="primary"
              size="default"
              @click="submit"
            >
              注册并登录
            </el-button>
          </el-form-item>
          <div class="to_login">
            <span>已有账号？</span>
            <el-link type="primary" @click="goLogin">去登录</el-link>
          </div>
        </el-form>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { User, Lock, Iphone } from '@element-plus/icons-vue'
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElNotification } from 'element-plus'
import { reqRegister } from '../../api/user'
import type { registerFormData } from '../../api/user/type'
import useUserStore from '../../store/modules/user'
import { SET_ACCESS_TOKEN } from '../../utils/token'
import { getTime } from '../../utils/time'

const $router = useRouter()
const userStore = useUserStore()
const registerForms = ref()
const loading = ref(false)

const registerForm = reactive<registerFormData>({
  phone: '',
  username: '',
  password: '',
  confirmPassword: '',
})

const goLogin = () => $router.push({ path: '/login' })

const validatorUserName = (rule: any, value: any, callback: any) => {
  if (!value) return callback(new Error('请输入账号'))
  if (value.length < 4) return callback(new Error('账号长度至少4位'))
  const reg = /^[a-zA-Z0-9._-]+$/
  if (!reg.test(value)) {
    return callback(new Error('账号只能包含字母、数字、下划线、短横线或点'))
  }
  callback()
}

const validatorPassword = (rule: any, value: any, callback: any) => {
  if (!value) return callback(new Error('请输入密码'))
  if (value.length < 6) return callback(new Error('密码长度至少6位'))
  const reg = /^[a-zA-Z0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?]+$/
  if (!reg.test(value)) {
    return callback(new Error('密码只能包含字母、数字和常见特殊字符'))
  }
  callback()
}

const validatorPhone = (rule: any, value: any, callback: any) => {
  const v = String(value || '').trim()
  if (!v) return callback(new Error('请输入手机号'))
  const reg = /^1\d{10}$/
  if (!reg.test(v)) return callback(new Error('手机号格式不正确'))
  callback()
}

const validatorConfirmPassword = (rule: any, value: any, callback: any) => {
  if (!value) return callback(new Error('请再次输入密码'))
  if (value !== registerForm.password) return callback(new Error('两次输入的密码不一致'))
  callback()
}

const rules = {
  phone: [
    { required: true, message: '请输入手机号', trigger: 'blur' },
    { trigger: ['blur', 'change'], validator: validatorPhone },
  ],
  username: [
    { required: true, message: '请输入账号', trigger: 'blur' },
    { trigger: ['blur', 'change'], validator: validatorUserName },
  ],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { trigger: ['blur', 'change'], validator: validatorPassword },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入密码', trigger: 'blur' },
    { trigger: ['blur', 'change'], validator: validatorConfirmPassword },
  ],
}

const submit = async () => {
  await registerForms.value.validate()
  loading.value = true
  try {
    const result = await reqRegister(registerForm)
    if (result.code !== 200) throw new Error(result.message || '注册失败')

    // 直接写入 token，并复用现有 userInfo 逻辑加载菜单/权限
    userStore.token = result.data.accessToken
    SET_ACCESS_TOKEN(result.data.accessToken)
    await userStore.userInfo()

    await $router.push({ path: '/' })
    ElNotification({
      type: 'success',
      message: '注册成功，欢迎加入',
      title: `HI,${getTime()}好`,
    })
  } catch (error) {
    ElNotification({
      type: 'error',
      message: (error as Error).message || '注册失败',
    })
  } finally {
    loading.value = false
  }
}
</script>

<style scoped lang="scss">
.register_container {
  width: 100%;
  height: 100vh;
  background: url('@/assets/images/background.jpg') no-repeat;
  background-size: cover;

  .register_form {
    position: relative;
    width: 80%;
    top: 26vh;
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

    .register_btn {
      width: 100%;
    }

    .to_login {
      display: flex;
      justify-content: center;
      gap: 8px;
      margin-top: 10px;
      color: rgba(255, 255, 255, 0.85);
    }
  }
}
</style>

