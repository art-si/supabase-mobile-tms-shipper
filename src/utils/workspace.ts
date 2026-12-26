import type { MobileIconName } from '@mobile-core/icons'

interface WorkspaceEntry {
  title: string
  icon: MobileIconName
  path: string
  menu: string
  permission?: string
  instruction?: string
}

const pending = { path: '/tms/waybill-management/pending', menu: 'TmsPendingWaybillList', icon: 'waybill' } as const

function finance(title: string, path: string, menu: string, icon: MobileIconName = 'document'): WorkspaceEntry {
  return { title, icon, path: '/fms/' + path, menu, permission: menu + ':View' }
}

function decision(title: string, slug: string, menu: string, icon: MobileIconName): WorkspaceEntry {
  return { title, icon, path: '/tms/business-decision/' + slug, menu }
}

export const WORKSPACES = {
  approval: { title: '审批工作台', icon: 'check', path: '/workflow/workbench', menu: 'WorkflowWorkbench' },
  delivery: { title: '签收与回单', icon: 'receipt', path: '/tms/delivery-management', menu: 'TmsDeliveryManagement', permission: 'TmsDeliveryManagement:View' },
  driverQuery: { title: '司机综合查询', icon: 'user', path: '/tms/driver-query', menu: 'TmsDriverQuery', permission: 'TmsDriverQuery:View' },
  monthly: decision('月度经营总览看板', 'monthly-overview', 'TmsReportMonthlyOverview', 'document'),
  tracking: decision('应收账款跟踪表', 'receivables', 'TmsReportReceivables', 'receipt'),
  vehicleProfit: decision('单车盈亏分析', 'vehicle-profit', 'TmsReportVehicleProfit', 'vehicle'),
  routeProfit: decision('线路盈亏分析', 'route-profit', 'TmsReportRouteProfit', 'nav'),
  productivity: decision('司机投产出分析', 'driver-productivity', 'TmsReportDriverProductivity', 'user'),
  orderProfit: decision('订单毛利分析', 'order-profit', 'TmsReportOrderProfit', 'waybill'),
  customerProfit: decision('客户毛利分析', 'customer-profit', 'TmsReportCustomerProfit', 'expense'),
  risk: decision('经营风险汇总', 'business-risk', 'TmsReportBusinessRisk', 'warning'),
  travel: finance('出差申请单', 'everyone-expense/travel-application', 'FinanceTravelApplication', 'nav'),
  loan: finance('借款单', 'everyone-expense/loan-application', 'FinanceLoanApplication', 'expense'),
  repayment: finance('还款单', 'everyone-expense/repayment', 'FinanceRepayment', 'document'),
  reimbursement: finance('费用报销单', 'everyone-expense/expense-reimbursement', 'FinanceExpenseReimbursement', 'receipt'),
  paymentRequest: finance('付款申请单', 'accounts-payable/payment-application', 'FinancePayableApplication'),
  payment: finance('付款单', 'accounts-payable/payment', 'FinancePayablePayment', 'expense'),
  payable: finance('财务应付单', 'accounts-payable/purchase-payable', 'FinancePurchasePayable', 'receipt'),
  receipt: finance('收款单', 'accounts-receivable/receipt', 'FinanceReceipt', 'receipt'),
  receivable: finance('财务应收单', 'accounts-receivable/financial-receivable', 'FinanceFinancialReceivable'),
  accountSet: finance('账套', 'accounting/account-set', 'FinanceAccountSet'),
  fundAccount: { title: '资金账户', icon: 'expense', path: '/fms/treasury/fund-account', menu: 'FinanceFundAccount' },
  payee: finance('收款信息', 'everyone-expense/payee-information', 'FinancePayeeInformation', 'user'),
  qaCustomer: { title: '测试客户', icon: 'user', path: '/tms/basic-data/customer', menu: 'TmsCustomer', permission: 'TmsCustomer:View' },
  qaOpening: { title: '零期初', icon: 'document', path: '/fms/accounting/opening-balance', menu: 'FinanceOpeningBalance' },
  invoice: finance('发票管理', 'settlement/invoice-management', 'FinanceInvoiceManagement', 'receipt'),
  profit: { title: '运单利润', icon: 'waybill', path: '/fms/settlement/waybill-profit', menu: 'FinanceWaybillProfit' },
  open: { title: '发货开单', icon: 'box', path: '/tms/order-open', menu: 'TmsOrderOpen', permission: 'TmsOrderOpen:Create' },
  pending: { title: '待配载运单', ...pending },
  loaded: { title: '已配载运单', icon: 'vehicle', path: '/tms/waybill-management/loaded', menu: 'TmsLoadedWaybillList' },
  dispatch: { title: '配载', ...pending, permission: 'TmsPendingWaybillList:Dispatch', instruction: '在待配载列表选择运输单，再点「配载调度」。' },
  merge: { title: '合单', ...pending, permission: 'TmsPendingWaybillList:Merge', instruction: '勾选允许合单的多张运输单，再点「合单配载」。' },
  split: { title: '拆单', ...pending, permission: 'TmsPendingWaybillList:Split', instruction: '选择原始运输单，点「拆单配载」并填各批货量。' },
  cargo: { title: '常用货物', icon: 'box', path: '/tms/basic-data/cargo', menu: 'TmsCargo' },
  address: { title: '地址', icon: 'location', path: '/tms/basic-data/customer-address', menu: 'TmsCustomerAddress' },
  driver: { title: '司机管理', icon: 'user', path: '/tms/basic-data/driver', menu: 'TmsDriver' },
  route: { title: '线路管理', icon: 'nav', path: '/tms/basic-data/favorite-route', menu: 'TmsFavoriteRoute' },
  vehicle: { title: '车辆管理', icon: 'vehicle', path: '/vms/vehicle-archive-manage', menu: 'VehicleArchiveManage' },
  trailer: { title: '挂车管理', icon: 'vehicle', path: '/vms/trailer-manage', menu: 'TrailerManage' },
  customerSettlement: { title: '客户对账', icon: 'receipt', path: '/fms/settlement/customer-settlement', menu: 'FinanceCustomerSettlement', permission: 'FinanceCustomerSettlement:View' },
  carrierSettlement: { title: '承运商对账', icon: 'document', path: '/fms/settlement/carrier-settlement', menu: 'FinanceCarrierSettlement', permission: 'FinanceCarrierSettlement:View' },
  driverSettlement: { title: '司机对账', icon: 'user', path: '/tms/driver-query', menu: 'TmsDriverQuery', permission: 'TmsDriverQuery:View', instruction: '选择司机并打开详情，核对司机费用明细、借还款和报销记录。' },
  expenses: { title: '运单费用', icon: 'expense', path: '/fms/settlement/waybill-cost', menu: 'FinanceWaybillCost', permission: 'FinanceWaybillCost:View' }
} satisfies Record<string, WorkspaceEntry>

export type WorkspaceKey = keyof typeof WORKSPACES
export const MASTER_DATA: WorkspaceKey[] = ['cargo', 'address', 'driver', 'route', 'vehicle', 'trailer']
export const SETTLEMENT: WorkspaceKey[] = ['customerSettlement', 'carrierSettlement', 'driverSettlement', 'expenses']
export const setupKeys = ['accountSet', 'fundAccount', 'payee', 'qaCustomer', 'qaOpening'] as const
export type SetupKey = typeof setupKeys[number]
export function isSetupKey(value: unknown): value is SetupKey {
  return setupKeys.some(key => key === value)
}

export const BUSINESS_GROUPS = [
  { tab: '业务', title: '流程审批', keys: ['approval'] },
  { tab: '业务', title: '运输管理', keys: ['delivery', 'driverQuery'] },
  { tab: '财务', title: '人人费用', keys: ['travel', 'loan', 'reimbursement', 'repayment'] },
  { tab: '财务', title: '应付款管理', keys: ['paymentRequest', 'payment', 'payable'] },
  { tab: '财务', title: '应收款管理', keys: ['receipt', 'receivable'] },
  { tab: '财务', title: '业务结算', keys: ['driverSettlement', 'customerSettlement', 'carrierSettlement', 'invoice', 'expenses', 'profit'] },
  { tab: '财务', title: '财务基础资料', keys: setupKeys },
  { tab: '经营', title: '经营决策', keys: ['monthly', 'tracking', 'vehicleProfit', 'routeProfit', 'productivity', 'orderProfit', 'customerProfit', 'risk'] }
] as const satisfies ReadonlyArray<{ tab: string; title: string; keys: readonly WorkspaceKey[] }>
type BusinessEntry = typeof BUSINESS_GROUPS[number]['keys'][number]
export type BusinessKey = Exclude<BusinessEntry, SetupKey>
export function isBusinessKey(value: unknown): value is BusinessKey {
  return !isSetupKey(value) && BUSINESS_GROUPS.some(group => group.keys.some(key => key === value))
}
export function openBusiness(key: BusinessEntry) {
  const url = isSetupKey(key) ? '/pages/finance/setup?key=' + key
    : key === 'driverSettlement' ? '/pages/mine/driver-settlement' : '/pages/business/index?key=' + key
  uni.navigateTo({ url })
}

export function workspace(key: WorkspaceKey): WorkspaceEntry { return WORKSPACES[key] }

export function isDispatchWorkspaceKey(key: WorkspaceKey) {
  return WORKSPACES[key].path === WORKSPACES.pending.path || WORKSPACES[key].path === WORKSPACES.loaded.path
}

export function isWorkspaceKey(value: unknown): value is WorkspaceKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WORKSPACES, value)
}

function workspaceBase(url?: string) {
  const base = url?.trim().replace(/\/+$/, '') || ''
  const match = /^(https?):\/\/([a-z0-9.-]+)(?::(\d+))?(?:\/[a-z0-9_-]+)*$/i.exec(base)
  if (!match || (match[3] && (Number(match[3]) < 1 || Number(match[3]) > 65535))) return ''
  if (match[1]?.toLowerCase() === 'https') return base
  // #ifdef H5
  const loopback = ['localhost', '127.0.0.1']
  if (import.meta.env.DEV && loopback.includes(window.location.hostname) && loopback.includes(match[2] || '')) return base
  // #endif
  return ''
}

/** First-party mobile TMS only. Never send a session to a message-supplied URL. */
export function mobileOrderUrl() {
  const base = workspaceBase(import.meta.env.VITE_TMS_MOBILE_URL)
  return base ? base + '/?fromShipper=1' : ''
}

export function workspaceUrl(path: string, query?: Record<string, string | number | boolean | null>, demo = false) {
  if (path === WORKSPACES.open.path || path === WORKSPACES.pending.path || path === WORKSPACES.loaded.path) return ''
  const configured = import.meta.env.VITE_TMS_WEB_URL?.trim()
  const base = workspaceBase(configured || (demo ? import.meta.env.VITE_TMS_DEMO_WEB_URL : ''))
  if (!base || !/^\/[a-z0-9_-][a-z0-9_/-]*$/i.test(path)) return ''
  const params = Object.entries(query || {})
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&')
  return `${base}/#${path}${params ? `?${params}` : ''}`
}

export function workspaceProduct(key: WorkspaceKey) {
  if (key === 'open') return '移动 TMS'
  return 'Web ' + workspace(key).path.split('/')[1].toUpperCase()
}

export function openWorkspace(key: WorkspaceKey, replace = false) {
  const url = '/pages/workspace/index?key=' + key
  if (replace) return uni.redirectTo({ url })
  return uni.navigateTo({ url })
}
