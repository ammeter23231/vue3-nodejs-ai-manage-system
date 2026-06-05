<template>
  <div class="permission-page">
    <el-input
      v-model="searchKeyword"
      placeholder="请输入菜单名称搜索..."
      clearable
      style="width: 320px; margin-bottom: 16px"
    />
    <el-table
    :data="PermisstionArr"
    style="width: 100%; margin-bottom: 20px"
    row-key="id"
    border
    :row-style="handleRowStyle"
  >
    <el-table-column label="名称" prop="name"></el-table-column>
    <el-table-column label="权限值" prop="code"></el-table-column>
    <el-table-column label="修改时间" prop="updateTime"></el-table-column>
    <el-table-column label="操作">
      <!-- row:即为已有的菜单对象|按钮的对象的数据 -->
      <template #="{ row, $index }">
        <el-button
          type="primary"
          @click="addPermisstion(row)"
          size="small"
          :disabled="row.level == 4 ? true : false"
        >
          {{ row.level == 3 ? '添加功能' : '添加菜单' }}
        </el-button>
        <el-button
          type="primary"
          @click="updatePermisstion(row)"
          size="small"
          :disabled="row.level == 1 ? true : false"
        >
          编辑
        </el-button>
        <el-popconfirm
          :title="`你确定要删除${row.name}?`"
          width="260px"
          @confirm="removeMenu(row.id)"
        >
          <template #reference>
            <el-button
              type="danger"
              size="small"
              :disabled="row.level == 1 ? true : false"
            >
              删除
            </el-button>
          </template>
        </el-popconfirm>
      </template>
    </el-table-column>
  </el-table>
  <!-- 对话框组件:添加或者更新已有的菜单的数据结构 -->
  <el-dialog
    v-model="dialogVisible"
    :title="menuData.id ? '更新菜单' : '添加菜单'"
  >
    <!-- 表单组件:收集新增与已有的菜单的数据 -->
    <el-form>
      <el-form-item label="名称">
        <el-input
          placeholder="请你输入菜单名称"
          v-model="menuData.name"
        ></el-input>
      </el-form-item>
      <el-form-item label="权限">
        <el-input
          placeholder="请你输入权限数值"
          v-model="menuData.code"
        ></el-input>
      </el-form-item>
    </el-form>
    <template #footer>
      <span class="dialog-footer">
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="save">确定</el-button>
      </span>
    </template>
  </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, reactive } from 'vue'
//引入获取菜单请求API
import {
  reqAllPermisstion,
  reqAllPermissionFlatList,
  reqAddOrUpdateMenu,
  reqRemoveMenu,
} from '@/api/acl/menu'
//引入ts类型
import type {
  MenuParams,
  PermissionFlatList,
  PermisstionList,
  Permisstion,
} from '@/api/acl/menu/type'
import { ElMessage } from 'element-plus'
import { usePermissionSearch } from './composables/usePermissionSearch'
//存储菜单的数据
let PermisstionArr = ref<PermisstionList>([])
//扁平化菜单数据（用于搜索过滤）
let permissionFlatList = ref<PermissionFlatList>([])
//搜索关键词
let searchKeyword = ref('')
const { keyword, visibleIds } = usePermissionSearch(
  permissionFlatList,
  searchKeyword,
)
//控制对话框的显示与隐藏
let dialogVisible = ref<boolean>(false)
//携带的参数
let menuData = reactive<MenuParams>({
  code: '',
  level: 0,
  name: '',
  pid: 0,
})
//组件挂载完毕
onMounted(() => {
  getHasPermisstion()
})
//获取菜单数据的方法
const getHasPermisstion = async () => {
  const [treeResult, flatResult] = await Promise.all([
    reqAllPermisstion(),
    reqAllPermissionFlatList(),
  ])
  if (treeResult.code == 200) {
    PermisstionArr.value = treeResult.data
  }
  if (flatResult.code == 200) {
    permissionFlatList.value = flatResult.data
  }
}

//搜索过滤：隐藏未命中节点及其父链之外的行
const handleRowStyle = ({ row }: { row: Permisstion }) => {
  if (keyword.value && !visibleIds.value.has(row.id as number)) {
    return { display: 'none' }
  }
  return {}
}

//添加菜单按钮的回调
const addPermisstion = (row: Permisstion) => {
  //清空数据
  Object.assign(menuData, {
    id: 0,
    code: '',
    level: 0,
    name: '',
    pid: 0,
  })
  //对话框显示出来
  dialogVisible.value = true
  //收集新增的菜单的level数值
  menuData.level = row.level + 1
  //给谁新增子菜单
  menuData.pid = row.id as number
}
//编辑已有的菜单
const updatePermisstion = (row: Permisstion) => {
  dialogVisible.value = true
  //点击修改按钮:收集已有的菜单的数据进行更新
  Object.assign(menuData, row)
}

//确定按钮的回调
const save = async () => {
  //发请求:新增子菜单|更新某一个已有的菜单的数据
  let result: any = await reqAddOrUpdateMenu(menuData)
  if (result.code == 200) {
    //对话框隐藏
    dialogVisible.value = false
    //提示信息
    ElMessage({
      type: 'success',
      message: menuData.id ? '更新成功' : '添加成功',
    })
    //再次获取全部最新的菜单的数据
    getHasPermisstion()
  }
}

// 修改后的删除回调
const removeMenu = async (id: number) => {
  try {
    // 发起请求
    let result = await reqRemoveMenu(id) // 如果请求失败则会跳转到catch继续执行

    // 如果执行到这里，说明 result.code 是 200（拦截器放行了）
    ElMessage({ type: 'success', message: '删除成功' })
    getHasPermisstion()
  } catch (error: any) {
    // 如果后端返回非 200，拦截器会 Promise.reject
    // 错误对象会被 catch 捕获，消息就在 error.message 中
    ElMessage({
      type: 'error',
      message: error.message || '删除失败',
    })
  }
}
</script>

<style scoped></style>
