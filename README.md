# 脚本拦截看板

登记跨域脚本拦截规则，核对启用前后的请求过滤及安全风险处置。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 拦截规则 | `filtr` | 拦截规则 | 规则名称、匹配模式、生效范围 |
| 跨域白名单 | `domain` | 跨域白名单 | 域名、通配范围、协议限制 |
| 脚本标签 | `script` | 脚本标签 | 标签来源、脚本摘要、哈希校验 |
| CSP策略 | `csp` | CSP策略 | 策略名称、允许来源、报告端点 |
| 违规事件 | `violation` | 违规事件 | 受侵资源、违规类型、发生时刻 |
| 注入检测 | `inject` | 注入检测 | 检测规则、目标元素、检测时刻 |
| 沙箱隔离 | `sandbox` | 沙箱隔离 | 隔离标识、宿主页面、隔离等级 |
| 内嵌框架 | `iframe` | 内嵌框架 | 框架来源、权限声明、嵌套深度 |
| Cookie策略 | `cookie` | Cookie策略 | 站点范围、跨站行为、安全标记 |
| 重定向链 | `redirect` | 重定向链 | 起始URL、跳转次数、最终目标 |
| 表单提交 | `form` | 表单提交 | 表单编号、提交目标、字段加密 |
| 存储审计 | `storage` | 存储审计 | 存储类型、键名列表、数据体积 |
| Worker审查 | `worker` | Worker审查 | Worker脚本、消息端口、终止条件 |
| eval追踪 | `eval` | eval追踪 | 调用来源、参数预览、异常处理 |
| 导航策略 | `nav` | 导航策略 | 目标URL、打开方式、来源验证 |
| 协议检查 | `protoc` | 协议检查 | 请求URL、协议版本、证书链 |
| 资源哈希 | `hash` | 资源哈希 | 资源路径、算法名称、哈希数值 |
| 污点汇集 | `sink` | 污点汇集 | 汇点路径、来源分支、流经标记 |

## 现场简报（草稿 / 发布分离）

旧版 `desk.html` 只有一个 `localStorage` 键 `field-bulletin`，保存即预览，两个旧标签页会互相覆盖，
`<aside>` 批注也会混进预览。新版把草稿和已发布正文拆成独立存储，页面如下：

| 页面 | 入口 | 职责 |
| --- | --- | --- |
| 旧版编辑台 | `desk.html` | 保留原行为，只读写 `field-bulletin`，用于模拟升级前打开的旧标签页 |
| 新版编辑台 | `editor.html` | 草稿列表、保存草稿、追回旧页保存、核对后确认发布 |
| 审读入口 | `bulletin.html` | 只读，仅渲染已确认发布的正文 |

存储键（均在浏览器 `localStorage`）：

- `field-bulletin`：旧版唯一存稿；新版首次进入时一次性迁移，之后旧页的新保存按「追回」收编成草稿。
- `field-bulletin:drafts`：草稿数组，保存原始 HTML，`<aside>仅供编辑核对</aside>` 等批注原样保留，
  在草稿列表回看时仍能找到。
- `field-bulletin:published`：已确认发布的正文，只有 `p / em / strong / br` 白名单排版；
  审读入口只认这一项，刷新后也只显示已确认正文。

白名单清洗逻辑在 `frontend/bulletin-safe.js`，旧 `bulletin.js` 与新版页面共用同一套规则。
`test/bulletin.flow.test.mjs` 用 jsdom 跑通「迁移 → 发布现场指引 → 旧标签页晚班保存被追回、
审读仍显示现场指引 → 确认发布晚班稿 → 审读显示晚班正文且无批注 → 刷新结果不变」全流程：

```bash
cd frontend
npm test
```

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `script-guard-desk:entries` 这一项，或调用 `resetModule(模块)`。
