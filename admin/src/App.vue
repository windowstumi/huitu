<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { FormInstance, FormRules } from 'element-plus';
import { api, token } from './api';

const loggedIn = ref(!!token()), busy = ref(false), section = ref('overview'), records = ref<any[]>([]), overview = ref<any>({}), page = ref(1), search = ref('');
const login = reactive({ username: 'admin', password: '' });
const loginForm = ref<FormInstance>();
const authenticating = ref(false), loginError = ref('');
const loginRules: FormRules = {
  username: [{ required: true, whitespace: true, message: '请输入管理员账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入登录密码', trigger: 'blur' }],
};
const sections = [{ id: 'overview', icon: '◫', label: '运营概览' }, { id: 'users', icon: '◎', label: '用户与账户' }, { id: 'models', icon: '✧', label: '模型与接口' }, { id: 'network', icon: '⇌', label: '网络与代理' }, { id: 'tasks', icon: '▦', label: '生成任务' }, { id: 'orders', icon: '▤', label: '充值订单' }, { id: 'packages', icon: 'ϟ', label: '算力套餐' }, { id: 'ledger', icon: '⇄', label: '算力流水' }, { id: 'audit', icon: '☷', label: '操作日志' }];
const networkForm = reactive({ mode: 'direct', proxyUrl: '' });
const networkSaved = ref<any>(null), networkModels = ref<any[]>([]), networkModelId = ref('');
const networkSaving = ref(false), networkTesting = ref(false), networkResult = ref<any>(null);
const networkDirty = computed(() => !networkSaved.value || networkForm.mode !== networkSaved.value.mode || (networkForm.mode === 'proxy' && networkForm.proxyUrl.trim() !== networkSaved.value.proxyUrl));
const modelDialog = ref(false), modelId = ref(''), packageDialog = ref(false), packageId = ref('');
const form = reactive<any>({ name: '', providerModel: '', baseUrl: '', apiKey: '', pricePoints: undefined, costFen: undefined, sizes: ['1024x1024'], enabled: true, mode: 'real', description: '' });
const packageForm = reactive<any>({ name: '', amountFen: 100, points: 100, enabled: true, sort: 1 });
const detail = ref<any>(null), detailDialog = ref(false), detailLoading = ref(false), detailLoadError = ref('');
const detailFailure = computed(() => [...(detail.value?.logs || [])].reverse().find((entry: any) => entry.event === 'provider.request_failed'));
const detailCause = computed(() => {
  let cause = detailFailure.value?.error;
  for (let i = 0; cause?.cause && i < 5; i++) cause = cause.cause;
  return cause;
});
const statuses: Record<string,string> = { queued: '排队中', running: '生成中', succeeded: '已完成', failed: '已失败', verifying: '待核实', pending: '待支付', paid: '已到账' };
const money = (n?: number) => Number.isFinite(n) ? `¥${(n! / 100).toFixed(2)}` : '—';
const date = (s: string) => s ? new Date(s).toLocaleString('zh-CN') : '—';
const short = (s: string) => s?.slice(0, 8) || '—';
const failure = (e: any) => ElMessage.error(e.message || '操作失败');
function visibleRows() { const q = search.value.trim().toLowerCase(); return q ? records.value.filter(r => JSON.stringify(r).toLowerCase().includes(q)) : records.value; }
async function load() {
  busy.value = true;
  try {
    if (section.value === 'overview') overview.value = await api('/admin/overview');
    else if (section.value === 'network') {
      const [settings, models] = await Promise.all([api('/admin/network'), api('/admin/models')]);
      networkSaved.value = settings; Object.assign(networkForm, settings); networkModels.value = models; networkResult.value = null;
      if (!models.some((m: any) => m.id === networkModelId.value)) networkModelId.value = models[0]?.id || '';
    } else records.value = await api(`/admin/${section.value}?page=${page.value}&pageSize=30`);
  }
  catch (e) { failure(e); } finally { busy.value = false; }
}
async function select(id: string) { section.value = id; search.value = ''; page.value = 1; records.value = []; await load(); }
async function saveNetwork() {
  networkSaving.value = true; networkResult.value = null;
  try {
    const result = await api('/admin/network', 'PATCH', { mode: networkForm.mode, proxyUrl: networkForm.proxyUrl.trim() });
    networkSaved.value = result; Object.assign(networkForm, result); ElMessage.success('网络配置已保存，对新请求立即生效');
  } catch (e) { failure(e); } finally { networkSaving.value = false; }
}
async function testNetwork() {
  networkTesting.value = true; networkResult.value = null;
  try { networkResult.value = await api('/admin/network/test', 'POST', { modelId: networkModelId.value }); }
  catch (e) { failure(e); } finally { networkTesting.value = false; }
}
async function signIn() {
  if (authenticating.value) return;
  loginError.value = '';
  const valid = await loginForm.value?.validate().catch(() => false);
  if (!valid) {
    loginError.value = '请填写管理员账号和密码后再登录';
    ElMessage.warning(loginError.value);
    return;
  }
  if (authenticating.value) return;
  authenticating.value = true;
  try {
    const result = await api('/auth/admin', 'POST', { username: login.username.trim(), password: login.password });
    if (typeof result?.token !== 'string' || !result.token || result?.user?.role !== 'admin') throw new Error('登录响应异常，请检查后端服务');
    sessionStorage.setItem('huituai_admin_token', result.token);
    login.password = '';
    section.value = 'overview'; page.value = 1; search.value = '';
    loggedIn.value = true;
    await nextTick();
    ElMessage.success('登录成功，欢迎回到管理控制台');
    await load();
  } catch (error) {
    loginError.value = error instanceof Error ? error.message : '登录失败，请稍后重试';
    ElMessage.error(loginError.value);
  } finally { authenticating.value = false; }
}
function signOut() { sessionStorage.removeItem('huituai_admin_token'); sessionStorage.removeItem('lumen_admin_token'); loggedIn.value = false; records.value = []; loginError.value = ''; ElMessage.success('已退出登录'); }
const sessionExpired = () => { loggedIn.value = false; loginError.value = '登录已过期，请重新登录'; };
function editModel(row?: any) { modelId.value = row?.id || ''; Object.assign(form, row ? { name: row.name, providerModel: row.providerModel, baseUrl: row.baseUrl, apiKey: '', pricePoints: row.pricePoints, costFen: row.costFen, sizes: [...row.sizes], enabled: row.enabled, mode: 'real', description: row.description } : { name: '', providerModel: '', baseUrl: '', apiKey: '', pricePoints: 10, costFen: 4, sizes: ['1024x1024', '1536x1024', '1024x1536'], enabled: true, mode: 'real', description: '' }); modelDialog.value = true; }
async function saveModel() { busy.value = true; try { const data = { ...form }; if (!data.apiKey) delete data.apiKey; await api(`/admin/models${modelId.value ? '/' + modelId.value : ''}`, modelId.value ? 'PATCH' : 'POST', data); modelDialog.value = false; ElMessage.success('模型配置已保存'); await load(); } catch (e) { failure(e); } finally { busy.value = false; } }
async function toggleUser(row: any) { try { await ElMessageBox.confirm(`确认${row.disabled ? '启用' : '停用'}此用户？`, '用户状态'); await api(`/admin/users/${row.id}`, 'PATCH', { disabled: !row.disabled }); ElMessage.success(row.disabled ? '用户已启用' : '用户已停用'); await load(); } catch (e: any) { if (e !== 'cancel' && e !== 'close') failure(e); } }
async function adjust(row: any) {
  try {
    const amount = await ElMessageBox.prompt('填写整数点数。正数增加，负数扣减。', '调整可用算力', { inputPattern: /^-?[1-9]\d{0,5}$/, inputErrorMessage: '请输入非零整数' });
    const reason = await ElMessageBox.prompt('请填写调整原因（至少 3 个字），操作会记录审计日志。', '调整原因', { inputValidator: v => (v || '').trim().length >= 3 || '原因至少 3 个字' });
    await api(`/admin/users/${row.id}/adjust`, 'POST', { amount: Number(amount.value), reason: reason.value }); ElMessage.success('已调整并记录流水'); await load();
  } catch (e: any) { if (e !== 'cancel' && e !== 'close') failure(e); }
}
async function release(row: any) {
  try { const reason = await ElMessageBox.prompt('确认已在供应商处核实费用和结果。此操作将全额释放冻结算力，请记录原因。', '核实并退回算力', { inputValidator: v => (v || '').trim().length >= 3 || '请填写原因，至少 3 个字' }); await api(`/admin/tasks/${row.id}/release`, 'POST', { reason: reason.value }); ElMessage.success('冻结算力已退回'); await load(); }
  catch (e: any) { if (e !== 'cancel' && e !== 'close') failure(e); }
}
function editPackage(row?: any) { packageId.value = row?.id || ''; Object.assign(packageForm, row ? { name: row.name, amountFen: row.amountFen, points: row.points, enabled: row.enabled, sort: row.sort } : { name: '', amountFen: 100, points: 100, enabled: false, sort: 1 }); packageDialog.value = true; }
async function savePackage() { try { await api(`/admin/packages${packageId.value ? '/' + packageId.value : ''}`, packageId.value ? 'PATCH' : 'POST', packageForm); packageDialog.value = false; ElMessage.success('套餐已保存'); await load(); } catch (e) { failure(e); } }
async function showDetail(row: any) {
  const id = row.id;
  detail.value = { ...row }; detailDialog.value = true; detailLoading.value = true; detailLoadError.value = '';
  try { const result = await api('/admin/tasks/' + id); if (detail.value?.id === id) detail.value = result; }
  catch (error) { if (detail.value?.id === id) detailLoadError.value = error instanceof Error ? error.message : '详情加载失败'; }
  finally { if (detail.value?.id === id) detailLoading.value = false; }
}
onMounted(() => { window.addEventListener('session-expired', sessionExpired); if (loggedIn.value) void load(); });
onUnmounted(() => window.removeEventListener('session-expired', sessionExpired));
</script>

<template>
  <div v-if="!loggedIn" class="login-screen"><div class="login-art"><div class="wordmark"><span>◈</span> 辉图AI <small>创作平台</small></div><div class="login-statement">想象力的背后，<br/><em>一切井然有序。</em></div><p>模型 · 任务 · 算力 · 用户</p><div class="login-orbit">✳</div><span class="login-version">辉图AI / CONSOLE 0.1</span></div><div class="login-right"><div class="login-box"><div class="eyebrow">WELCOME BACK</div><h1>登录管理控制台</h1><p>管理你的 AI 创作平台</p><el-alert v-if="loginError" class="login-error" :title="loginError" type="error" show-icon :closable="false" role="alert"/><el-form ref="loginForm" :model="login" :rules="loginRules" label-position="top" @submit.prevent="signIn"><el-form-item label="管理员账号" prop="username"><el-input v-model="login.username" size="large" placeholder="请输入管理员账号" autocomplete="username" :disabled="authenticating" @input="loginError = ''"/></el-form-item><el-form-item label="登录密码" prop="password"><el-input v-model="login.password" size="large" placeholder="请输入密码" type="password" show-password autocomplete="current-password" :disabled="authenticating" @input="loginError = ''"/></el-form-item><el-button class="login-submit" type="primary" size="large" native-type="submit" :loading="authenticating" :disabled="authenticating">{{ authenticating ? '正在验证身份…' : '进入控制台 →' }}</el-button><p v-if="authenticating" class="login-pending" role="status" aria-live="polite">正在验证身份，请稍候…</p></el-form><div class="login-help">初始账号和密码见服务端项目的 .env 配置。<br/>请勿将管理员账号用于用户端登录。</div></div><div class="login-copyright">© 辉图AI · 每一份灵感，都值得认真对待</div></div></div>

  <div v-else class="admin-shell">
    <aside class="sidebar"><div class="wordmark"><span>◈</span> 辉图AI <small>控制台</small></div><div class="nav-heading">工作空间</div><button v-for="item in sections" :key="item.id" :class="{ active: section === item.id }" @click="select(item.id)"><span>{{ item.icon }}</span>{{ item.label }}<b v-if="section === item.id">·</b></button><div class="aside-bottom"><div><i></i> 平台管理系统</div><small>本地开发版 · v0.1.0</small></div></aside>
    <main><header><div>管理控制台 <span>/</span> <strong>{{ sections.find(s => s.id === section)?.label }}</strong></div><div class="header-right"><a href="http://localhost:5173" target="_blank" rel="noopener">访问用户端 ↗</a><span class="admin-avatar">A</span><span>管理员</span><button @click="signOut">退出</button></div></header>
      <div class="workspace" v-loading="busy"><div class="page-title"><div><div class="eyebrow">辉图AI / {{ section.toUpperCase() }}</div><h1>{{ sections.find(s => s.id === section)?.label }}</h1><p>{{ section === 'overview' ? '关注创作、用户和每一笔算力的流转。' : '配置与操作将按权限执行，重要变更记录审计日志。' }}</p></div><div><el-button @click="load">↻ 刷新数据</el-button><el-button v-if="section === 'models'" type="primary" @click="editModel()">＋ 添加模型</el-button><el-button v-if="section === 'packages'" type="primary" @click="editPackage()">＋ 添加套餐</el-button></div></div>

      <template v-if="section === 'overview'">
        <div class="notice"><strong>真实 API 模式</strong> · 图片生成调用已配置供应商，成本为配置单价估算。在线支付尚未接入，充值收入仅统计已确认到账的真实订单。</div>
        <div class="stat-grid"><div class="stat-card"><span>创作用户</span><b>{{ overview.users ?? '—' }}<small>人</small></b><p>已建立账户的用户</p><i>◎</i></div><div class="stat-card"><span>累计生成任务</span><b>{{ overview.taskCount ?? '—' }}<small>次</small></b><p>{{ overview.completed ?? '—' }} 次完成 · {{ overview.pending ?? '—' }} 次进行中 / 待核实</p><i>✧</i></div><div class="stat-card"><span>真实充值收入</span><b>{{ money(overview.realRevenueFen) }}</b><p>已确认到账的充值订单</p><i>ϟ</i></div><div class="stat-card"><span>真实模型估算成本</span><b>{{ money(overview.estimatedCostFen) }}</b><p>不含待核实任务及服务器费用</p><i>◫</i></div></div>
        <div class="dashboard-grid"><section class="card"><div class="card-heading"><h2>模型定价</h2><span class="tag">API 配置</span></div><div v-if="overview.modelPricing?.length"><div v-for="item in overview.modelPricing" :key="item.id" class="ledger-row"><span>{{ item.name }}</span><span>{{ item.pricePoints }} 点 / 张 · 成本 {{ money(item.costFen) }}</span></div></div><p v-else class="footnote">暂无模型定价，请先配置供应商模型。</p><p class="footnote" v-if="overview.pointsPerYuan">1 元 = {{ overview.pointsPerYuan }} 点。售价和成本来自模型配置，实际成本需与供应商账单核对。</p></section><section class="card"><div class="card-heading"><h2>开始管理</h2><span class="muted">QUICK ACTIONS</span></div><button class="quick-link" @click="select('models')"><span>✧</span><div>配置生成模型<small>模型名称、API、参数及定价</small></div><b>↗</b></button><button class="quick-link" @click="select('tasks')"><span>▦</span><div>查看生成任务<small>处理异常，核实冻结算力</small></div><b>↗</b></button><button class="quick-link" @click="select('users')"><span>◎</span><div>用户与算力账户<small>查询余额、停用用户、人工调账</small></div><b>↗</b></button></section></div>
        <section class="card status-card"><div><span class="status-icon">◈</span><div><h2>创作有序，灵感自由。</h2><p>作品保存在服务器目录，暂未启用过期删除。请提醒用户及时保存到本地。</p></div></div><el-button @click="select('tasks')">查看任务 →</el-button></section>
      </template>

      <section v-else-if="section === 'network'" class="card network-card">
        <div class="card-heading"><h2>服务器出站代理</h2><el-tag v-if="networkSaved" :type="networkSaved.mode === 'proxy' ? 'success' : 'info'">当前：{{ networkSaved.mode === 'proxy' ? '代理' : '直连' }}</el-tag></div>
        <el-alert type="info" :closable="false" show-icon title="127.0.0.1 指运行 API 的服务器本机。请先启动该机器上的代理程序；这里配置的是 HTTP / HTTPS 或混合端口，不是 SOCKS 端口。"/>
        <el-alert v-if="networkSaved && !networkSaved.supported" type="warning" :closable="false" title="当前服务器不支持代理配置，请升级至 Node.js 24。"/>
        <el-form label-position="top" class="edit-form" :disabled="!networkSaved || networkSaving || networkTesting">
          <el-form-item label="连接方式"><el-radio-group v-model="networkForm.mode" @change="networkResult = null"><el-radio-button value="direct">直接连接</el-radio-button><el-radio-button value="proxy" :disabled="!networkSaved?.supported">使用代理</el-radio-button></el-radio-group></el-form-item>
          <el-form-item v-if="networkForm.mode === 'proxy'" label="代理地址"><el-input v-model="networkForm.proxyUrl" placeholder="http://127.0.0.1:7890" maxlength="300" @input="networkResult = null"/><p class="network-note">例如 FlClash 的 HTTP / 混合端口。不支持在地址中填写账号密码。</p></el-form-item>
          <p class="network-note">保存到数据库后优先于 .env，重启后保留。配置作用于生图、结果下载和微信登录等外部请求，本机 API 请求绕过代理。</p>
          <el-button type="primary" :loading="networkSaving" :disabled="!networkDirty" @click="saveNetwork">保存并生效</el-button>
          <p v-if="networkSaved" class="network-note">当前生效：{{ networkSaved.proxyUrl || '直接连接' }} · 配置来源：{{ networkSaved.source === 'database' ? '数据库' : '.env 默认值' }}</p>
          <el-divider/>
          <el-form-item label="测试供应商连接"><el-select v-model="networkModelId" placeholder="请先添加供应商模型" style="width:100%" @change="networkResult = null"><el-option v-for="model in networkModels" :key="model.id" :value="model.id" :label="model.name"/></el-select></el-form-item>
          <el-button :loading="networkTesting" :disabled="networkDirty || !networkModelId" @click="testNetwork">测试已保存配置</el-button>
          <p class="network-note">{{ networkDirty ? '请先保存配置再测试。' : '仅发送 HEAD 请求检查网络，不提交生成任务，不扣除算力，不验证 API 密钥。' }}</p>
        </el-form>
        <template v-if="networkResult"><el-alert :type="networkResult.ok ? 'success' : 'error'" :title="networkResult.message" :closable="false" show-icon/><p class="network-note">{{ networkResult.endpoint }} · {{ networkResult.elapsedMs }} ms · {{ networkResult.proxyUrl || '直接连接' }}</p><pre v-if="networkResult.error" class="network-error">{{ JSON.stringify(networkResult.error, null, 2) }}</pre></template>
      </section>

      <section v-else class="card table-card">
        <div class="table-toolbar"><div><b>{{ sections.find(s => s.id === section)?.label }}</b><span class="muted">本页 {{ records.length }} 条</span></div><el-input v-model="search" placeholder="搜索当前页…" clearable style="width: 230px"/></div>
        <el-table v-if="section === 'users'" :data="visibleRows()" empty-text="暂无用户，先到用户端登录体验">
          <el-table-column label="用户" min-width="170"><template #default="{ row }"><div class="table-user"><span class="mini-avatar">L</span><div>{{ row.nickname }}<small>{{ short(row.id) }}</small></div></div></template></el-table-column><el-table-column label="可用算力" min-width="100"><template #default="{ row }"><b>{{ row.account?.available || 0 }}</b> 点</template></el-table-column><el-table-column label="冻结算力" min-width="100"><template #default="{ row }">{{ row.account?.frozen || 0 }} 点</template></el-table-column><el-table-column label="状态" width="100"><template #default="{ row }"><el-tag :type="row.disabled ? 'danger' : 'success'" effect="plain">{{ row.disabled ? '已停用' : '正常' }}</el-tag></template></el-table-column><el-table-column label="注册时间" min-width="170"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column><el-table-column label="操作" width="160" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="adjust(row)">调账</el-button><el-button link :type="row.disabled ? 'success' : 'danger'" @click="toggleUser(row)">{{ row.disabled ? '启用' : '停用' }}</el-button></template></el-table-column>
        </el-table>

        <el-table v-if="section === 'models'" :data="visibleRows()"><el-table-column label="模型" min-width="200"><template #default="{ row }"><b>{{ row.name }}</b><small class="table-sub">{{ row.providerModel }}</small></template></el-table-column><el-table-column label="模式" width="110"><template #default="{ row }"><el-tag type="success">真实 API</el-tag></template></el-table-column><el-table-column label="定价" width="115"><template #default="{ row }">{{ row.pricePoints }} 点 / 张</template></el-table-column><el-table-column label="成本 / 张" width="105"><template #default="{ row }">{{ money(row.costFen) }}</template></el-table-column><el-table-column label="API / 凭证" min-width="180"><template #default="{ row }"><span>{{ row.baseUrl }}</span><small class="table-sub">{{ row.hasKey ? '● 已配置加密凭证' : '○ 未配置凭证' }}</small></template></el-table-column><el-table-column label="状态" width="90"><template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'" effect="plain">{{ row.enabled ? '上架' : '下架' }}</el-tag></template></el-table-column><el-table-column label="操作" width="100" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="editModel(row)">编辑配置</el-button></template></el-table-column></el-table>

        <el-table v-if="section === 'tasks'" :data="visibleRows()"><el-table-column label="任务 / 用户" min-width="130"><template #default="{ row }"><span class="mono">{{ short(row.id) }}</span><small class="table-sub">用户 {{ short(row.userId) }}</small></template></el-table-column><el-table-column prop="prompt" label="提示词" min-width="220" show-overflow-tooltip/><el-table-column prop="modelName" label="模型" min-width="170"/><el-table-column label="生成状态" width="105"><template #default="{ row }"><el-tag :type="row.status === 'succeeded' ? 'success' : row.status === 'verifying' ? 'danger' : 'info'">{{ statuses[row.status] }}</el-tag></template></el-table-column><el-table-column label="作品状态" width="105"><template #default="{ row }"><el-tag :type="row.deletedAt ? 'danger' : 'success'" effect="plain">{{ row.deletedAt ? '已删除' : '正常' }}</el-tag></template></el-table-column><el-table-column label="删除时间" min-width="165"><template #default="{ row }">{{ date(row.deletedAt) }}</template></el-table-column><el-table-column prop="error" label="异常原因" min-width="240" show-overflow-tooltip><template #default="{ row }"><span :class="{ 'task-error-text': row.error }">{{ row.error || '—' }}</span></template></el-table-column><el-table-column label="结算 / 预占" width="110"><template #default="{ row }">{{ row.charged }} / {{ row.reserved }} 点</template></el-table-column><el-table-column label="创建时间" min-width="165"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column><el-table-column label="操作" width="145" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="showDetail(row)">详情</el-button><el-button v-if="row.status === 'verifying'" link type="warning" @click="release(row)">核实退回</el-button></template></el-table-column></el-table>

        <el-table v-if="section === 'orders'" :data="visibleRows()"><el-table-column label="订单编号" min-width="160"><template #default="{ row }"><span class="mono">{{ short(row.id) }}</span><small class="table-sub">用户 {{ short(row.userId) }}</small></template></el-table-column><el-table-column label="金额" width="110"><template #default="{ row }">{{ money(row.amountFen) }}</template></el-table-column><el-table-column prop="points" label="算力点" width="100"/><el-table-column label="支付渠道" width="120"><template #default="{ row }"><el-tag>{{ row.channel === 'wechat' ? '微信支付' : row.channel }}</el-tag></template></el-table-column><el-table-column label="状态" width="100"><template #default="{ row }">{{ statuses[row.status] || row.status }}</template></el-table-column><el-table-column label="下单时间" min-width="175"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column><el-table-column label="到账时间" min-width="175"><template #default="{ row }">{{ date(row.paidAt) }}</template></el-table-column></el-table>

        <el-table v-if="section === 'packages'" :data="visibleRows()"><el-table-column prop="name" label="套餐名称" min-width="160"/><el-table-column label="售价" width="130"><template #default="{ row }">{{ money(row.amountFen) }}</template></el-table-column><el-table-column prop="points" label="算力点" width="130"/><el-table-column prop="sort" label="排序" width="100"/><el-table-column label="状态" min-width="100"><template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '上架' : '下架' }}</el-tag></template></el-table-column><el-table-column label="操作" width="110"><template #default="{ row }"><el-button link type="primary" @click="editPackage(row)">编辑套餐</el-button></template></el-table-column></el-table>

        <el-table v-if="section === 'ledger'" :data="visibleRows()"><el-table-column label="用户" width="110"><template #default="{ row }">{{ short(row.userId) }}</template></el-table-column><el-table-column prop="note" label="说明" min-width="280"/><el-table-column label="变动" width="100"><template #default="{ row }"><b :class="row.amount >= 0 ? 'positive' : 'negative'">{{ row.amount > 0 ? '+' : '' }}{{ row.amount }}</b></template></el-table-column><el-table-column prop="available" label="变动后可用" width="110"/><el-table-column prop="frozen" label="变动后冻结" width="110"/><el-table-column label="时间" min-width="180"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column></el-table>

        <el-table v-if="section === 'audit'" :data="visibleRows()"><el-table-column prop="action" label="操作类型" min-width="150"/><el-table-column label="管理员" width="120"><template #default="{ row }">{{ short(row.adminId) }}</template></el-table-column><el-table-column label="目标" width="120"><template #default="{ row }">{{ short(row.targetId) }}</template></el-table-column><el-table-column label="变更内容" min-width="300" show-overflow-tooltip><template #default="{ row }">{{ JSON.stringify(row.details) }}</template></el-table-column><el-table-column label="时间" min-width="180"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column></el-table>
        <div class="pagination" v-if="!['models','packages'].includes(section)"><el-button :disabled="page === 1" @click="page--; load()">上一页</el-button><span>第 {{ page }} 页</span><el-button :disabled="records.length < 30" @click="page++; load()">下一页</el-button></div>
      </section>
      <footer>辉图AI · 管理控制台 <span>请妥善保管 API 凭证与管理账号</span></footer>
      </div>
    </main>
    <el-drawer v-model="modelDialog" :title="modelId ? '编辑模型配置' : '添加图片模型'" size="min(530px, 95vw)"><el-alert type="info" :closable="false" title="兼容 OpenAI 图片接口：/images/generations 与 /images/edits。其他协议需开发适配器。"/><el-form label-position="top" class="edit-form"><el-form-item label="展示名称"><el-input v-model="form.name"/></el-form-item><el-form-item label="上游模型标识"><el-input v-model="form.providerModel"/></el-form-item><el-form-item label="API 基础地址（HTTPS）"><el-input v-model="form.baseUrl" placeholder="例如 https://fanrenapi.com/v1"/><div class="api-address-hint">填写 API 基础地址，需包含版本前缀；凡人 API 使用 https://fanrenapi.com/v1，不要填写网站首页或完整生图接口。</div></el-form-item><el-form-item :label="modelId ? 'API Key（留空保留原密钥）' : 'API Key'"><el-input v-model="form.apiKey" type="password" show-password autocomplete="off"/></el-form-item><div class="form-cols"><el-form-item label="售价（点 / 张）"><el-input-number v-model="form.pricePoints" :min="1" :max="100000"/></el-form-item><el-form-item label="成本（分 / 张）"><el-input-number v-model="form.costFen" :min="0" :max="100000"/></el-form-item></div><el-form-item label="支持尺寸"><el-checkbox-group v-model="form.sizes"><el-checkbox value="1024x1024">1:1</el-checkbox><el-checkbox value="1536x1024">3:2</el-checkbox><el-checkbox value="1024x1536">2:3</el-checkbox></el-checkbox-group></el-form-item><el-form-item label="简介"><el-input v-model="form.description" type="textarea" :rows="2" maxlength="200"/></el-form-item><el-form-item label="用户端上架"><el-switch v-model="form.enabled"/></el-form-item><el-alert type="warning" :closable="false" :title="`单张毛利估算：${money(form.pricePoints - form.costFen)}。已提交任务保留原定价快照。`"/></el-form><template #footer><el-button @click="modelDialog = false">取消</el-button><el-button type="primary" :loading="busy" @click="saveModel">保存配置</el-button></template></el-drawer>
    <el-dialog v-model="packageDialog" :title="packageId ? '编辑算力套餐' : '添加算力套餐'" width="450px"><el-form label-position="top"><el-form-item label="名称"><el-input v-model="packageForm.name"/></el-form-item><el-form-item label="金额（分）"><el-input-number v-model="packageForm.amountFen" :min="100" :step="100" @change="packageForm.points = packageForm.amountFen"/></el-form-item><el-form-item label="算力点（1 分 = 1 点）"><el-input-number v-model="packageForm.points" disabled/></el-form-item><el-form-item label="排序"><el-input-number v-model="packageForm.sort" :min="0" :max="100"/></el-form-item><el-form-item label="上架"><el-switch v-model="packageForm.enabled"/></el-form-item></el-form><template #footer><el-button @click="packageDialog = false">取消</el-button><el-button type="primary" @click="savePackage">保存</el-button></template></el-dialog>
    <el-drawer v-model="detailDialog" title="生成任务详情" size="min(860px, 95vw)" append-to-body>
      <template v-if="detail">
        <div class="task-detail-actions"><el-button :loading="detailLoading" @click="showDetail(detail)">刷新详情</el-button></div>
        <el-alert v-if="detail.error" :title="detail.error" type="error" :closable="false" show-icon class="task-detail-alert"/>
        <el-alert v-if="detailLoadError" :title="detailLoadError" type="warning" :closable="false" class="task-detail-alert"/>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="任务编号">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item label="生成状态">{{ statuses[detail.status] || detail.status }}</el-descriptions-item>
          <el-descriptions-item label="作品状态"><el-tag :type="detail.deletedAt ? 'danger' : 'success'" effect="plain">{{ detail.deletedAt ? '已删除' : '正常' }}</el-tag></el-descriptions-item>
          <el-descriptions-item label="删除时间">{{ date(detail.deletedAt) }}</el-descriptions-item>
          <el-descriptions-item label="预占 / 结算">{{ detail.reserved }} / {{ detail.charged }} 点</el-descriptions-item>
          <el-descriptions-item label="尺寸 / 数量">{{ detail.size }} / {{ detail.quantity }}</el-descriptions-item>
          <el-descriptions-item label="提示词">{{ detail.prompt }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ date(detail.createdAt) }}</el-descriptions-item>
          <el-descriptions-item label="更新时间">{{ date(detail.updatedAt) }}</el-descriptions-item>
        </el-descriptions>
        <h3>请求诊断</h3>
        <el-descriptions v-if="detailFailure" :column="1" border>
          <el-descriptions-item label="失败阶段">{{ detailFailure.stage }}</el-descriptions-item>
          <el-descriptions-item label="请求地址">{{ detailFailure.endpoint }}</el-descriptions-item>
          <el-descriptions-item label="耗时">{{ detailFailure.elapsedMs }} ms</el-descriptions-item>
          <el-descriptions-item label="底层错误码">{{ detailCause?.code || detailCause?.name || '—' }}</el-descriptions-item>
          <el-descriptions-item label="底层错误">{{ detailCause?.message || '—' }}</el-descriptions-item>
        </el-descriptions>
        <el-empty v-else-if="!detailLoading" description="没有找到该任务的详细日志；早期任务可能只保存了上方错误信息" :image-size="64"/>
        <el-collapse v-if="detail.logs?.length" class="task-logs"><el-collapse-item title="完整请求日志（已脱敏，时间为 UTC）" name="logs"><pre>{{ JSON.stringify(detail.logs, null, 2) }}</pre></el-collapse-item></el-collapse>
        <div class="detail-images"><a v-for="image in detail.outputs" :key="image.id" :href="image.url" target="_blank" rel="noopener"><img :src="image.url" alt="生成结果"/></a></div>
      </template>
    </el-drawer>
  </div>
</template>

<style>
.api-address-hint { margin-top: 6px; color: #87978c; font-size: 11px; line-height: 1.7; }
.network-card{max-width:850px}.network-note{font-size:12px;color:#728476;line-height:1.8;overflow-wrap:anywhere}.network-error{padding:16px;background:#f6f8fa;font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.network-card>.el-alert+.el-alert{margin-top:12px}
.login-error { margin-bottom: 20px; text-align: left; }
.login-pending { margin: 12px 0 0; color: #6b7f70; font-size: 12px; text-align: center; }
:root{font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;color:#29333e;background:#f4f6f8;font-synthesis:none;--el-color-primary:#42795b;--el-color-primary-light-3:#699b7e;--el-color-primary-light-5:#8ab49b;--el-color-primary-light-7:#b4d0bd;--el-color-primary-light-8:#cedfd3;--el-color-primary-light-9:#eaf2ec;--el-color-primary-dark-2:#305c43;--el-border-radius-base:7px;--el-font-size-base:13px}*{box-sizing:border-box}body{margin:0}button,input{font-family:inherit}button{cursor:pointer}a{color:inherit;text-decoration:none}.wordmark{display:flex;align-items:center;gap:10px;color:#eef4ee;font-size:25px;letter-spacing:3px;font-weight:600}.wordmark>span{color:#b7f78a;font-size:40px;line-height:1}.wordmark>small{font-size:8px;letter-spacing:2px;font-weight:400;color:#7b9983;align-self:flex-end;margin-bottom:6px}.login-screen{display:flex;min-height:100vh}.login-art{width:46%;position:relative;background:#111c1a;padding:50px 55px;overflow:hidden}.login-statement{font-size:38px;line-height:1.65;color:#dce8df;margin-top:110px;position:relative;z-index:1}.login-statement em{font-style:normal;color:#b7f78a}.login-art p{color:#7e9989;font-size:13px;letter-spacing:4px;margin-top:30px}.login-orbit{position:absolute;right:-50px;bottom:50px;color:#375844;font-size:450px;line-height:1;transform:rotate(20deg)}.login-version{position:absolute;bottom:40px;left:55px;font-size:9px;letter-spacing:2px;color:#5c7766}.login-right{flex:1;display:flex;align-items:center;justify-content:center;background:#fcfdfc;position:relative;padding:50px}.login-box{width:350px}.eyebrow{font-size:9px;letter-spacing:1.6px;color:#809487;font-weight:600;margin-bottom:12px}h1{font-size:26px;font-weight:600;margin:0 0 12px;color:#23332a}.login-box>p{font-size:13px;color:#8c9990;margin-bottom:40px}.login-submit{width:100%;margin-top:10px}.login-help{font-size:11px;color:#929c95;line-height:1.9;margin-top:25px}.login-copyright{position:absolute;bottom:32px;font-size:10px;color:#a0aaa4}.admin-shell{min-height:100vh}.sidebar{position:fixed;top:0;bottom:0;left:0;width:218px;background:#13201d;padding:32px 17px;color:#a8bbb1;display:flex;flex-direction:column;z-index:20}.sidebar .wordmark{padding:0 8px 47px;font-size:24px}.sidebar .wordmark>span{font-size:36px}.nav-heading{font-size:10px;letter-spacing:2px;color:#5b7767;padding:0 18px 17px}.sidebar>button{display:flex;align-items:center;gap:13px;border:0;background:none;text-align:left;color:#8da79a;font-size:12px;padding:15px 18px;margin-bottom:7px;border-radius:8px}.sidebar>button>span{font-size:21px;width:21px;text-align:center}.sidebar>button>b{margin-left:auto;font-size:25px;line-height:1}.sidebar>button.active{background:#2c4031;color:#c0ef9c}.aside-bottom{margin-top:auto;border-top:1px solid #2a3a30;padding:23px 13px 0}.aside-bottom>div{font-size:11px;color:#8da796;display:flex;align-items:center;gap:8px}.aside-bottom i{width:5px;height:5px;background:#abd98c;border-radius:50%}.aside-bottom>small{font-size:9px;color:#506d5c;display:block;margin-top:10px}.admin-shell>main{margin-left:218px}header{height:76px;background:#fff;border-bottom:1px solid #e6ebe8;display:flex;justify-content:space-between;align-items:center;padding:0 34px;font-size:11px;color:#95a098}header>div>span{margin:0 12px;color:#bec9c1}header strong{color:#52665a;font-weight:500}.header-right{display:flex;align-items:center;gap:14px;color:#5c6a60}.header-right>span{margin:0;color:#5c6a60}.header-right>a{margin-right:10px;font-size:11px}.admin-avatar{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:#e9f0e8;color:#4f7158!important}.header-right>button{border:0;background:none;font-size:11px;color:#909c93}.workspace{padding:34px;max-width:1650px;margin:auto}.page-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:28px;gap:20px}.page-title .eyebrow{font-size:8px;margin-bottom:10px}.page-title h1{font-size:27px;letter-spacing:.5px;margin-bottom:10px}.page-title p{font-size:12px;color:#8b9790;margin:0}.notice{padding:15px 18px;border:1px solid #e4dcc9;background:#faf8f1;color:#a18d59;border-radius:8px;font-size:11px;line-height:1.8;margin-bottom:24px}.notice strong{font-weight:500;color:#8b7545}.stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}.stat-card{background:#fff;border:1px solid #e2e8e3;border-radius:10px;padding:24px;position:relative;overflow:hidden}.stat-card>span{font-size:12px;color:#86958b;display:block}.stat-card>b{display:block;margin:18px 0;font-size:32px;color:#294334;font-weight:600;letter-spacing:-1px}.stat-card small{font-weight:400;font-size:11px;color:#96a39a;margin-left:8px;letter-spacing:0}.stat-card>p{font-size:10px;color:#a0aba4;margin:0}.stat-card>i{position:absolute;right:24px;top:20px;font-size:22px;font-style:normal;color:#90b39b}.dashboard-grid{display:grid;grid-template-columns:1.15fr 1fr;gap:22px;margin-top:24px}.card{background:#fff;border:1px solid #e2e8e3;border-radius:10px;padding:25px}.card-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:25px}.card h2{margin:0;font-size:15px;font-weight:500;color:#3a4d40}.tag{font-size:9px;background:#eef5ec;color:#7d9b74;border:1px solid #d7e6d0;padding:4px 7px;border-radius:4px}.muted{font-size:10px;color:#99a59d}.price-equation{display:flex;justify-content:space-between;gap:20px;margin:32px 0}.price-equation>div{flex:1}.price-equation span{display:block;font-size:11px;color:#8b9b8f}.price-equation b{display:block;font-size:23px;margin-top:15px;font-weight:500;color:#35573e}.price-equation em{font-weight:300;font-style:normal;font-size:17px;color:#acb9ae;margin:0 10px}.pricing-bar{display:flex;border-radius:7px;overflow:hidden;font-size:10px;height:35px}.cost-bar{width:40%;background:#e1e8e2;display:flex;align-items:center;justify-content:center;color:#718775}.margin-bar{width:60%;background:#cae9b8;display:flex;align-items:center;justify-content:center;color:#5b8050}.footnote{font-size:10px;color:#9aa69d;line-height:1.9;margin:18px 0 0}.quick-link{width:100%;display:flex;align-items:center;text-align:left;border:0;background:none;gap:13px;padding:15px 0;border-bottom:1px solid #eff2ef}.quick-link:last-child{border:0;padding-bottom:0}.quick-link>span{width:35px;height:35px;display:flex;align-items:center;justify-content:center;background:#eff5ee;color:#7a9d70;border-radius:8px;font-size:23px}.quick-link>div{font-size:12px;color:#526759}.quick-link small{display:block;font-size:10px;color:#a1aba3;margin-top:7px}.quick-link>b{font-weight:400;color:#9cac9e;margin-left:auto}.status-card{margin-top:24px;display:flex;align-items:center;justify-content:space-between;background:linear-gradient(100deg,#eaf1e5,#f5f8f2);border-color:#dce7d6}.status-card>div{display:flex;align-items:center;gap:20px}.status-icon{font-size:40px;color:#8eaf7c}.status-card p{font-size:11px;color:#8ba080;margin:10px 0 0}.table-card{padding:0;overflow:hidden}.table-toolbar{padding:22px;display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid #eef2ef}.table-toolbar b{font-size:13px;font-weight:500;margin-right:16px}.el-table{--el-table-header-bg-color:#f8faf8;--el-table-border-color:#edf1ee;--el-table-row-hover-bg-color:#f6f9f5;color:#66756a;font-size:12px}.el-table th.el-table__cell{font-size:11px;font-weight:500;color:#93a096;padding:15px 0}.el-table td.el-table__cell{padding:17px 0}.el-table .cell{padding-left:20px;padding-right:20px}.el-table__inner-wrapper::before{display:none}.table-user{display:flex;gap:10px;align-items:center}.mini-avatar{display:flex;justify-content:center;align-items:center;width:31px;height:31px;background:#eef4eb;color:#7b976f;border-radius:50%}.table-user small{display:block;color:#a4aea6;font-size:10px;margin-top:6px}.table-sub{display:block;font-size:10px;color:#a0aca3;margin-top:7px}.mono{font-family:monospace;font-size:12px}.pagination{padding:18px 23px;display:flex;justify-content:flex-end;align-items:center;gap:15px}.pagination>span{color:#98a49a;font-size:11px}.positive{color:#51815b}.negative{color:#b18a60}footer{font-size:9px;color:#a8b3ab;display:flex;justify-content:space-between;margin-top:30px;letter-spacing:.5px}.edit-form{margin-top:24px}.form-cols{display:flex;gap:20px}.form-cols>.el-form-item{flex:1;min-width:0}.form-cols .el-input-number{width:100%}.el-form-item__label{font-size:12px;color:#728476}.detail-images{display:flex;gap:15px;flex-wrap:wrap;margin-top:22px}.detail-images img{width:150px;height:150px;object-fit:contain;border:1px solid #e1e8e3;border-radius:6px}@media(max-width:1200px){.sidebar{width:190px}.admin-shell>main{margin-left:190px}.workspace{padding:26px}.stat-grid{gap:12px}.stat-card{padding:20px 15px}.stat-card>b{font-size:28px}.stat-card>i{right:16px}.dashboard-grid{gap:15px}.price-equation b{font-size:20px}}@media(max-width:900px){.sidebar{width:165px;padding:25px 10px}.sidebar .wordmark{font-size:20px;gap:5px;padding-left:5px}.sidebar .wordmark>small{font-size:7px}.sidebar>button{padding:13px 12px;font-size:11px;gap:10px}.admin-shell>main{margin-left:165px}header{padding:0 20px}.header-right>a{display:none}.workspace{padding:22px}.stat-grid{grid-template-columns:repeat(2,1fr)}.dashboard-grid{grid-template-columns:1fr}.page-title{align-items:flex-start}.page-title h1{font-size:24px}.status-card{gap:20px}.login-art{padding:35px}.login-statement{font-size:29px}.login-right{padding:30px}}@media(max-width:650px){.sidebar{position:relative;width:100%;height:auto;flex-direction:row;flex-wrap:wrap;gap:3px;padding:15px}.sidebar .wordmark{width:100%;padding:0 10px 15px}.sidebar>button{padding:8px;font-size:10px;margin:0;gap:5px}.sidebar>button>span{font-size:15px;width:auto}.nav-heading,.aside-bottom{display:none}.admin-shell>main{margin:0}header{height:55px;padding:0 15px}.header-right{gap:8px;font-size:10px}.workspace{padding:18px 13px}.page-title{gap:10px}.page-title p{font-size:10px;line-height:1.8}.page-title>.el-button,.page-title .el-button{font-size:11px}.notice{font-size:10px}.stat-card>p{font-size:9px;line-height:1.7}.status-card{padding:18px}.status-card>div{gap:10px}.status-card p{font-size:10px;line-height:1.7}.status-icon{display:none}.status-card .el-button{display:none}.table-toolbar{padding:16px}.table-toolbar .el-input{width:150px!important}.table-toolbar .muted{display:none}.login-art{display:none}.login-right{min-height:100vh;padding:25px}.login-copyright{font-size:8px}.login-box{width:100%;max-width:350px}footer{font-size:8px}footer>span{display:none}}
.task-error-text{color:#b64a3c}.task-detail-actions{display:flex;justify-content:flex-end;margin-bottom:16px}.task-detail-alert{margin-bottom:16px}.task-logs{margin-top:20px}.task-logs pre{margin:0;padding:14px;background:#f6f8fa;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:1.6}
</style>
