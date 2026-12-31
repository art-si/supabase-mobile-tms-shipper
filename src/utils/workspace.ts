import type { MobileIconName } from '@mobile-core/icons'

interface WorkspaceEntry {
  title: string
  icon: MobileIconName
  path: string
  menu: string
  permission?: string
}

const pending = { path: '/tms/waybill-management/pending', menu: 'TmsPendingWaybillList', icon: 'waybill' } as const

function finance(title: string, path: string, menu: string, icon: MobileIconName = 'document'): WorkspaceEntry {
  return { title, icon, path: '/fms/' + path, menu, permission: menu + ':View' }
}

function decision(title: string, slug: string, menu: string, icon: MobileIconName): WorkspaceEntry {
  return { title, icon, path: '/tms/business-decision/' + slug, menu }
}

export const WORKSPACES = {
  exceptions: { title: '异常报备', icon: 'warning', path: '/tms/operations-analysis/order-exceptions', menu: 'TmsReportOrderExceptions' },
  waybillList: { title: '运单列表', icon: 'waybill', path: '/tms/order-list', menu: 'TmsOrderList', permission: 'TmsOrderList:View' },
  orderQuery: { title: '运输订单综合查询', icon: 'document', path: '/tms/order-query', menu: 'TmsOrderQuery', permission: 'TmsOrderQuery:View' },
  pickupAppointment: { title: '提货预约', icon: 'box', path: '/tms/waybill-management/pickup-appointment', menu: 'TmsPickupAppointment' },
  deliveryAppointment: { title: '送货预约', icon: 'vehicle', path: '/tms/waybill-management/delivery-appointment', menu: 'TmsDeliveryAppointment' },
  serviceCase: { title: '投诉咨询', icon: 'document', path: '/tms/basic-data/service-case', menu: 'TmsServiceCase', permission: 'TmsServiceCase:View' },
  blacklist: { title: '司机黑名单', icon: 'warning', path: '/tms/basic-data/driver-blacklist', menu: 'TmsDriverBlacklist', permission: 'TmsDriverBlacklist:View' },
  driverCertification: { title: '司机认证', icon: 'user', path: '/tms/basic-data/driver', menu: 'TmsDriver', permission: 'TmsDriver:View' },
  companyCertification: { title: '公司认证', icon: 'document', path: '/tms/basic-data/company-certification', menu: 'TmsCompanyCertification', permission: 'TmsCompanyCertification:View' },
  approval: { title: '审批工作台', icon: 'check', path: '/workflow/workbench', menu: 'WorkflowWorkbench' },
  delivery: { title: '签收与回单', icon: 'receipt', path: '/tms/delivery-management', menu: 'TmsDeliveryManagement', permission: 'TmsDeliveryManagement:View' },
  contract: { title: '运输合同', icon: 'document', path: '/tms/basic-data/contract', menu: 'TmsContract', permission: 'TmsContract:View' },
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
  refund: finance('收款退款单', 'accounts-receivable/receipt-refund', 'FinanceReceiptRefund', 'receipt'),
  receivable: finance('财务应收单', 'accounts-receivable/financial-receivable', 'FinanceFinancialReceivable'),
  invoice: finance('发票管理', 'settlement/invoice-management', 'FinanceInvoiceManagement', 'receipt'),
  profit: { title: '运单利润', icon: 'waybill', path: '/fms/settlement/waybill-profit', menu: 'FinanceWaybillProfit' },
  open: { title: '发货开单', icon: 'box', path: '/tms/order-open', menu: 'TmsOrderOpen', permission: 'TmsOrderOpen:Create' },
  pending: { title: '待配载运单', ...pending },
  loaded: { title: '已配载运单', icon: 'vehicle', path: '/tms/waybill-management/loaded', menu: 'TmsLoadedWaybillList' },
  dispatch: { title: '配载', ...pending, permission: 'TmsPendingWaybillList:Dispatch' },
  merge: { title: '合单', ...pending, permission: 'TmsPendingWaybillList:Merge' },
  split: { title: '拆单', ...pending, permission: 'TmsPendingWaybillList:Split' },
  cargo: { title: '常用货物', icon: 'box', path: '/tms/basic-data/cargo', menu: 'TmsCargo' },
  address: { title: '地址', icon: 'location', path: '/tms/basic-data/customer-address', menu: 'TmsCustomerAddress' },
  driver: { title: '司机管理', icon: 'user', path: '/tms/basic-data/driver', menu: 'TmsDriver' },
  route: { title: '线路管理', icon: 'nav', path: '/tms/basic-data/favorite-route', menu: 'TmsFavoriteRoute' },
  vehicle: { title: '车辆管理', icon: 'vehicle', path: '/vms/vehicle-archive-manage', menu: 'VehicleArchiveManage' },
  trailer: { title: '挂车管理', icon: 'vehicle', path: '/vms/trailer-manage', menu: 'TrailerManage' },
  customerSettlement: { title: '客户对账', icon: 'receipt', path: '/fms/settlement/customer-settlement', menu: 'FinanceCustomerSettlement', permission: 'FinanceCustomerSettlement:View' },
  carrierSettlement: { title: '承运商对账', icon: 'document', path: '/fms/settlement/carrier-settlement', menu: 'FinanceCarrierSettlement', permission: 'FinanceCarrierSettlement:View' },
  driverSettlement: { title: '司机对账', icon: 'user', path: '/tms/driver-query', menu: 'TmsDriverQuery', permission: 'TmsDriverQuery:View' },
  expenses: { title: '运单费用', icon: 'expense', path: '/fms/settlement/waybill-cost', menu: 'FinanceWaybillCost', permission: 'FinanceWaybillCost:View' }
} satisfies Record<string, WorkspaceEntry>

export type WorkspaceKey = keyof typeof WORKSPACES
export const MASTER_DATA: WorkspaceKey[] = ['cargo', 'address', 'driver', 'route', 'vehicle', 'trailer']
export const SETTLEMENT: WorkspaceKey[] = ['customerSettlement', 'carrierSettlement', 'driverSettlement', 'expenses']
export const BUSINESS_GROUPS = [
  { tab: '业务', title: '流程审批', keys: ['approval'] },
  { tab: '业务', title: '运输管理', keys: ['waybillList', 'pickupAppointment', 'deliveryAppointment', 'exceptions', 'orderQuery', 'delivery', 'driverQuery', 'contract'] },
  { tab: '业务', title: '认证与服务', keys: ['driverCertification', 'companyCertification', 'serviceCase', 'blacklist'] },
  { tab: '财务', title: '人人费用', keys: ['travel', 'loan', 'reimbursement', 'repayment'] },
  { tab: '财务', title: '应付款管理', keys: ['paymentRequest', 'payment', 'payable'] },
  { tab: '财务', title: '应收款管理', keys: ['receipt', 'refund', 'receivable'] },
  { tab: '财务', title: '业务结算', keys: ['driverSettlement', 'customerSettlement', 'carrierSettlement', 'invoice', 'expenses', 'profit'] },
  { tab: '经营', title: '经营决策', keys: ['monthly', 'tracking', 'vehicleProfit', 'routeProfit', 'productivity', 'orderProfit', 'customerProfit', 'risk'] }
] as const satisfies ReadonlyArray<{ tab: string; title: string; keys: readonly WorkspaceKey[] }>
export const DECISIONS = BUSINESS_GROUPS.find(group => group.tab === '经营')!.keys
export type BusinessKey = typeof BUSINESS_GROUPS[number]['keys'][number]
export function isBusinessKey(value: unknown): value is BusinessKey {
  return BUSINESS_GROUPS.some(group => group.keys.some(key => key === value))
}
export function openBusiness(key: BusinessKey) {
  uni.navigateTo({ url: staffWorkspaceUrl(key) })
}

export function workspace(key: WorkspaceKey): WorkspaceEntry { return WORKSPACES[key] }

export function isDispatchWorkspaceKey(key: WorkspaceKey) {
  return WORKSPACES[key].path === WORKSPACES.pending.path || WORKSPACES[key].path === WORKSPACES.loaded.path
}

export function isWorkspaceKey(value: unknown): value is WorkspaceKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WORKSPACES, value)
}

/** Mobile destinations for staff menu entries and existing bookmarks. */
export function staffWorkspaceUrl(key: WorkspaceKey) {
  if (key === 'open') return '/pages/order/StaffCreate'
  if (isDispatchWorkspaceKey(key)) return '/pages/order/index?mode=' + (key === 'loaded' ? 'loaded' : 'pending')
  if (MASTER_DATA.includes(key)) return '/pages/mine/Master?key=' + key
  if (key === 'driverSettlement') return '/pages/mine/DriverSettlement'
  return '/pages/business/index?key=' + key
}

export function customerWorkspaceUrl(key: WorkspaceKey) {
  if (key === 'cargo' || key === 'address') return '/pages/mine/Saved?kind=' + key
  if (key === 'customerSettlement') return '/pages/mine/Statements'
  if (key === 'open') return '/pages/order/Create'
  return ''
}
