# TMS 货主端

亿企工场 TMS 的货主移动端。货主提交发货委托，按原始运输单跟踪发运、到达、分批签收和回单。服务商在 Art Supabase TMS 中继续配载、派车和归档。

项目使用 Uni-app、Vue 3、TypeScript、Pinia 和 Wot Design Uni，从主仓复用以司机端为基准的样式与主题组件，支持 H5 和微信小程序。项目技能位于 `.agents/skills`，上游来源和版本记录在 `node_modules/supabase-mobile-pro/skills-lock.json`。

## 功能

| 入口 | 功能 |
| --- | --- |
| 发货 | 货主提交原始运输单，支持多项货物和选用常用地址。员工在当前页进入移动 TMS 开单。 |
| 运单 | 货主查看订单、运输批次和回单。员工可查看待配载、已配载运单，并进入 Web TMS 办理配载、合单、拆单。 |
| 消息 | 货主查看自己订单的运输更新并标记已读。员工查看已有的通知和待办。 |
| 我的 · 基础数据 | 货主管理自己的常用货物、地址。员工按授权进入货物、常用地址、司机、线路、车辆、挂车管理。 |
| 我的 · 业务结算 | 货主查看本企业已确认的客户对账单和明细。员工可按司机核对运单费用、借款、还款和报销，按授权进入客户对账、承运商对账和运单费用工作台。 |

## 员工移动工作台

使用与 Web Pro 同一项目的员工账号。H5 和微信共用页面及接口。绑定货主优先进入原货主流程。只具备配载等原运输权限的员工仍从运单页进入。具有下列任一功能的员工进入「工作台」，空分类自动隐藏。

| 分类 | 手机端操作 | 数据和授权 |
| --- | --- | --- |
| 业务 · 流程审批 | 查看待我审批、我已处理、我发起的流程，核对业务快照，填写意见，同意或驳回 | 平台 WorkflowWorkbench 菜单。本人任务按 sys_user.id 过滤，处理调用 act_workflow_task。驳回需填写原因 |
| 业务 · 运输管理 | 查看已签收和已完成运输单、回单图片、司机关联车辆、驾照到期日、出车、资质、违章与事故，进入司机对账 | TmsDeliveryManagement、TmsDriverQuery 及对应查看权限 |
| 财务 · 人人费用 | 出差、借款、报销、还款制单，编辑费用草稿，提交审批。可从出差单发起报销、从借款单发起报销或还款 | 按单据核对查看、新增、编辑、删除明细、下推及支付等权限。支持多条明细、费用归属、项目、税额、多个收款账户及凭证 |
| 财务 · 应付款管理 | 付款申请单、付款单、财务应付单制单、提审、审核。按申请生成付款单，补填付款账户，登记付款，匹配应付核销 | 付款申请使用 FinancePayableApplication，独立于承运商付款申请。核销还需 FinancePayableWriteoff 权限 |
| 财务 · 应收款管理 | 收款单、财务应收单制单、提审、审核。确认到账及收款核销 | 使用 FinanceReceiptWriteoff 授权，财务应收单入口还检查该单据的核销权限 |
| 财务 · 业务结算 | 客户与承运商对账制单、发票登记和关联、运单费用录入、转报销及付款。可查询司机费用和借还款流水、运单利润 | 对账、发票、费用草稿可提审。司机各类流水分别授权。金额按字段授权显示，隐藏金额不会当成零 |
| 经营 · 经营决策 | 月度经营总览、应收跟踪、单车和线路盈亏、司机投产出、订单和客户毛利、经营风险 | 逐张报表按对应菜单开放。调用 tms_management_report，默认当月截至今日。区间汇总取服务端结果 |

列表支持搜索、刷新、分页。审批、签收与回单、司机综合查询和经营报表在前台列表首屏每 30 秒重新拉取，展开详情或加载多页后暂停自动刷新。提交动作前重新检查授权，提交结果不确定时先回查列表。没有在客户端新增角色、审批流定义或账务规则。

### 财务办理

- 在报销单内按申请人选择可冲借款，冲抵金额不能超过借款可用额和报销合计。全额冲抵时无需收款账户，部分冲抵时按净额分配收款账户。归还借款则走还款单，收款后由服务端更新余额。
- 付款和到账沿用 Web Pro 的资金流水登记。完成银行操作后再核对单据、账户尾号、日期和金额并确认。移动端不向银行发起转账。模拟账和真实账分开处理。网络异常且结果不明时，回列表核对后再决定是否重新办理。
- 核销从已审核的应收应付单或已确认的收付款单进入。选择对应明细、核销日期及金额，按服务端可用余额和账套等规则复核，支持部分核销。跨币种、跨客户和批量调账仍用 Web Pro。
- 附件使用 Web Pro 的 attachments 存储桶和 sys_attachment。单文件上限 20 MB，按企业与内容摘要去重，支持 JPG、PNG、WebP、GIF、PDF、Word 和 Excel，图片凭证只收图片。附件在选择后上传，删除关联或放弃单据不删除资源库文件。当前存储桶为公开读，持链接可查看，请勿上传未经脱敏的敏感资料。微信代理需支持二进制上传，并配置请求、下载域名。

配置 VITE_TMS_WEB_URL 后可用列表下方的 Web 入口。出差行程区划源自 Web Pro 的 public/data/pca-code.json。微信将业务、财务、结算、我的、运单拆为分包，既有入口地址不变。

### 隔离回归

在本应用目录用 PowerShell 执行。验证命令使用独立输出和无效的测试域名。浏览器拦截模拟接口，不产生实际审批、资金操作或业务单据。

~~~powershell
$env:VITE_SUPABASE_URL = 'https://qa-logistics.invalid'
$env:VITE_SUPABASE_MP_URL = $env:VITE_SUPABASE_URL
$env:VITE_SUPABASE_KEY = 'sb_publishable_qa_workflow'
$env:VITE_ENABLE_DEMO = 'true'
$env:VITE_TMS_DEMO_WEB_URL = 'https://web-fixture.invalid'
pnpm typecheck
pnpm exec mobile-pro uni build -p h5 --outDir dist/qa-business-h5
pnpm exec mobile-pro uni build -p mp-weixin --outDir dist/qa-business-mp-weixin
node scripts/business-h5.mjs
node scripts/check-weixin-build.mjs
node --test scripts/expense.test.mjs scripts/finance.test.mjs scripts/settlement.test.mjs scripts/workspace.test.mjs
node scripts/expense-h5.mjs
node scripts/finance-h5.mjs
node scripts/settlement-h5.mjs
$env:TMS_SMOKE_BUILD = (Resolve-Path 'dist/qa-business-h5').Path
node scripts/smoke-h5.mjs
~~~

正式联调需使用已授权的测试租户，以 Web 核对单据、流程历史、报表区间及金额掩码。在微信开发者工具和真机上检查分包加载、合法域名、键盘、返回和附件预览。不可将上述测试配置用于发布。

### 2026-12-26 分阶段验收记录

| 阶段 | 本地验收结果 |
| --- | --- |
| 业务规则 | 14 项单元测试通过，覆盖单据权限、金额精度、冲借款、付款及核销等校验。主仓 19 项抽屉、系统返回和视口测试通过。 |
| 移动 H5 | Chrome 模拟触控，覆盖 320、375、390、440 像素宽度和深浅色。使用模拟接口验证员工审批、费用、应收应付、业务结算，含附件上传与去重、部分冲抵、全额冲抵、部分核销、超额拦截、余额变化、权限收回及结果不明时停止重复提交。 |
| 退出和导航 | 员工账号在 320 像素暗色界面取消退出后会话保留，确认仅发一次退出请求。货主演示在连续选择站点、地址和货物后检查退出确认框、键盘焦点循环、Esc 返回、点击遮罩及退出回登录页。公共抽屉相关的 15 个应用通过类型检查和隔离 H5 构建。货主、员工工作台和运输员工三个入口均检查底栏各按钮、触摸滚动、末项可见及返回后恢复滚动。 |
| 微信小程序 | 构建通过，17 个页面的 JS、WXML、JSON 及页面注册通过产物检查。主包 982,644 字节，5 个分包均小于 2 MiB。此项仅验证编译产物。 |

本轮未用生产数据制单或收付款，未做微信、安卓或鸿蒙真机验收。H5 证据来自浏览器自动化。

## 本地运行

开发和构建使用 [supabase-mobile-pro](https://gitee.com/art-si/supabase-mobile-pro) 的公共组件和样式。单独检出时，`pnpm install` 会从 Gitee 下载锁定提交的主仓源码包。在主仓的 `modules/` 中开发时会使用主仓源码，也可用 `MOBILE_PRO_ROOT` 指定联调目录。

使用 Node.js 22 或更高版本及 pnpm 11。

```powershell
pnpm install --frozen-lockfile
pnpm dev:h5
```

开发环境可从登录页进入演示。演示包含分批运输、部分签收和样例回单，试填的委托保存在当前页面会话中。设置 `VITE_ENABLE_DEMO=true` 可在预览构建中开启演示入口。

```powershell
pnpm typecheck
pnpm build:h5
pnpm build:mp-weixin
```

H5 输出到 `docs/`，小程序输出到 `dist/build/mp-weixin`。小程序发布时，在 `src/manifest.json` 配置货主端 AppID，并在微信公众平台配置 Supabase 或 HTTPS 代理的 request、downloadFile 合法域名。

H5 浏览器回归可在 dev server 运行后执行 `pnpm audit:h5`。默认检查 `http://127.0.0.1:5186/`，如需其他端口可设置 `TMS_SMOKE_URL`。

发布到 GitHub Pages 时，运行 `pnpm build:h5`，将生成的 `docs/`（包括 `.nojekyll`）提交到货主端仓库的发布分支。打开仓库的 **Settings → Pages**，选择 **Deploy from a branch**，设置该分支和 `/docs`。H5 使用相对资源路径和 hash 路由，可以直接部署在仓库子路径下。要让线上预览保留「进入演示」，构建前设置 `VITE_ENABLE_DEMO=true`。正式登录的环境配置见下节。

## 接入现有 TMS

1. 当前 Supabase 项目已配置货主端数据库接口。数据库变更由 Art Supabase Pro 统一维护和直接校验，不在移动仓保留逐版本 SQL。复用现有订单、配载明细、运单和编号规则。
2. 发布 Edge Function。函数使用项目内置的 Auth 和 service-role 环境变量。

   ```powershell
   supabase functions deploy tms-shipper --project-ref <project-ref>
   ```

3. 在后台「用户管理 → 移动端账号 → 新建货主账号」为每位客户联系人开通个人账号，关联客户企业和可选的开单归属人。支持邮箱密码及后台登记的登录手机号密码；微信手机号另由本人授权绑定。没有开单归属人的账号显示只读状态，可查单，不能发货。启用 `tms.order` 自动编号后才可提交委托。已有账号不能更换客户企业，换企业需新建个人账号。

4. 复制 `.env.example` 为 `.env.local`。填写 `VITE_SUPABASE_URL` 和该项目的 `VITE_SUPABASE_KEY`（publishable key 或旧版 anon key）。小程序需要代理时填 `VITE_SUPABASE_MP_URL`，代理应提供 `/auth/v1`、`/rest/v1`、`/functions/v1` 和 `/storage/v1`。
5. 员工发货开单需同时有 `TmsOrderOpen` 和 `TmsOrderOpen:Create`。H5 货主端 `VITE_TMS_MOBILE_URL` 指向独立第一方移动 TMS，移动 TMS `VITE_MOBILE_SHIPPER_ORIGIN` 对应货主端精确来源。Pro 联调脚本会传入本机地址，独立启动时请在各自的 `.env.local` 配置。二者使用同一 Auth 项目，在当前页用 Pro 专用通道复核后传递短期会话，不传刷新令牌。微信需要将移动 TMS HTTPS 域名登记为业务域名，并由员工在移动 TMS 登录。
6. 为员工其他操作配置 `VITE_TMS_WEB_URL`，填 Art Supabase Pro 的完整部署根地址，保留子目录路径。仅本机 H5 开发允许环回 HTTP 地址。未配置时，演示账号可使用 `VITE_TMS_DEMO_WEB_URL`，其他账号不会跳转。微信小程序还需将 Web TMS 域名登记为 `web-view` 业务域名。Web 工作台沿用独立登录会话及现有角色、按钮权限。已在 Web TMS 用户资料登记手机号的员工可通过 `login-with-phone` 登录员工工作台，货主绑定使用独立的 Auth UID。
7. 微信小程序的「手机一键登录」通过 `VITE_ENABLE_WECHAT_PHONE_LOGIN=true` 开启。统一服务 `mobile-wechat-auth` 由 Art Supabase Pro 部署。当前验收共用司机 AppID 和服务端凭据，独立凭据配置完整后可切换。先凭密码登录，10 分钟内在「我的」授权绑定。以后可一键登录，每次检查当前客户或员工权限。配置和接口约定见主仓 `supabase/README.md`。H5 使用账号密码。

## 业务规则

- 委托保存为 `tms_order` 的待配载原始运输单。服务商在 Web TMS「待配载运单」内选择车辆和指定司机派单；司机端只显示分给自己的任务并确认接单，不做抢单或货主直接派单。货主在订单详情刷新运输进度，按原单号核对对应批次和回单。收发站点来自服务商已启用的站点，运输、配送和结算字段沿用 Web 开单的公路、送货上门、到付初始值。运价和费用由服务商处理。
- 账号范围由服务端按租户和发货客户绑定校验。停用账号、客户或租户会停止访问。货主 Auth UID 单独用于货主端，开单归属人对应 TMS 内部审计，提交记录保留实际货主 Auth UID。
- 拆单按配载明细展示每个批次。合单只展示本单的签收数量和时间，整车共用附件需由服务商按单提供。独占批次可查看带有该运单归属的签收图片。
- 提交以请求标识去重。网络重试使用同一个标识，只有第一次提交生成运输单号。
- 常用货物、地址和已读状态保存在货主账号下。对账单按发货客户和租户读取。

[English](README.en.md)
