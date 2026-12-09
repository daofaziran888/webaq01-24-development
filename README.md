# 环境监测记录

登记流域监测点位与水质分析数据，管理样品流转与超标报警，生成监测月报。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

路由是 `frontend/src/router/` 下的轻量实现（history API + 响应式路径），
不依赖 vue-router；台账视图与归档受理面板都按需加载，首屏脚本控制在 46 KB 以内。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue  全部模块共享工作台
│   ├── src/views/ArchiveIntake.vue  分析报告「接收归档」面板（点击后才加载）
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/domain/archive.ts 归档清单导入 / 继续受理 / 按归档号核查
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
| 监测站点 | `station` | 监测站点 | 站点编号、所属流域、监测类型 |
| 水质记录 | `water` | 水质记录 | 采样点位、溶解氧值、浊度读数 |
| 噪声监测 | `noise` | 噪声监测 | 监测点位、分贝读数、监测时段 |
| 气体分析 | `air` | 气体分析 | 监测点位、二氧化硫、氮氧化物 |
| 土壤检测 | `soil` | 土壤检测 | 采样编号、有机质、重金属 |
| 巡查路径 | `patrol` | 巡查路径 | 起点编号、终点编号、路径长度 |
| 监测设备 | `device` | 监测设备 | 设备编号、校准日期、下次维护 |
| 分析报告 | `lab` | 分析报告 | 样本编号、检测指标、分析方法 |
| 现场照片 | `photo` | 现场照片 | 拍摄对象、拍摄时段、照片序号 |
| 流量测定 | `flow` | 流量测定 | 断面编号、流速读数、过流面积 |
| 浮游生物 | `plankton` | 浮游生物 | 采样编号、优势种群、密度计数 |
| 底泥记录 | `sediment` | 底泥记录 | 断面编号、泥层厚度、有机质值 |
| 超标报警 | `alert` | 超标报警 | 监测项目、超标倍数、通知对象 |
| 样品流转 | `transfer` | 样品流转 | 样品编号、接收单位、送样日期 |
| 标样核查 | `calibration` | 标样核查 | 标样编号、标样浓度、核查结果 |
| 监测月报 | `monthly` | 监测月报 | 统计月份、流域名称、达标率 |
| 班次交班 | `handover` | 班次交班 | 交班人员、接班人员、待办事项 |
| 数据审核 | `audit` | 数据审核 | 审核编号、审核结论、审核日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 领域层与归档受理面板不进首屏：动作触发或点击「接收归档」时才按需加载对应脚本。
- 想回到初始数据：清掉浏览器里 `enviro-monitor-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 归档清单导入与继续受理（分析报告）

归档员在「分析报告」台账点 **接收归档**，按来样关系登记整组档案（如北溪实验站的
LB-ARCH-31 / LB-ARCH-32，对应样品流转 SAMPLE-0031 / SAMPLE-0032）：

- **清单导入**：批量核对各件在样品流转中的实际签收（存在同样品编号且「已确认」的流转记录）。
  已签收件生成有效报告（已确认）并落一条数据审核待办；未签收件保留办理号码
  （`BL-<归档号>-<序号>`），不生成审核。
- **继续受理**：另一件实际签收后，在原归档号下补办未签收件；已受理件只生效一次，
  同一份清单重复或并发提交不会重复生成审核。
- **按归档号核查**：面板内可分清哪件已可办、哪件待签收；已受理件也可到「数据审核」
  台账按归档号检索审核编号办理。未签收件没有审核记录，不能用作审核结论。
- **回执**：导入与继续受理各阶段回执（`RCPT-<归档号>-<轮次>`）都持久化在
  `enviro-monitor-desk:archive-intake`，可按归档号查回，且与审核台账保持一致。
