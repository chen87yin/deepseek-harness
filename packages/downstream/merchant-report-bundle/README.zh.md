---
description: "将商户报表 Host 服务和报表中心 Client 页面加入可安装的 dsh profile。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-merchant-report-bundle

[English](README.md) | 中文

## 概述

使用本 Bundle 向 dsh profile 加入商户报表生成和运行记录，无需写入上游 Bundle。它挂载 Host API 集成、Client 报表中心以及生成的 Remote 包注册。移除 Bundle 后，下一次启动 profile 时侧栏入口和服务一并移除。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

将其安装到已提供企业账号和 Typert Loader 的 profile：

```text
dsh plugin --profile desktop add @deepseek-ai/dsh-merchant-report-bundle
dsh plugin --profile desktop remove @deepseek-ai/dsh-merchant-report-bundle
```

将 `DSH_MERCHANT_REPORT_API_BASE` 设置为报表 API 基址，通常为 `https://host/api/v1`。缺少该值会使 Host 行在加载时失败。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

补丁更新现有 `typert-loader` 包列表，并插入 `merchant-report` 与 `merchant-report-ui` 两行。Host 包拥有 HTTP 认证与校验，Client 包拥有全部可见报表界面。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [商户报表 Host](../merchant-report/README.zh.md) 负责认证 API。
- [报表中心 UI](../../client/ui-report-center/README.zh.md) 负责 Client 页面。
- [Web 应用 Bundle](../../bundle/web-app/README.zh.md) 提供 UI 使用的 shell Slots。

<a id="model-experience"></a>
## 模型体验

经由插入的 Host 与 Client 包间接提供，二者都不增加模型可见行为。

#### KV Cache 影响

无。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- Bundle 依赖企业账号认证，不自行创建账号会话。
- 定时报表执行不属于本 Bundle。
- API 基址保持为部署配置，而不是 Bundle 常量。
- profile 补丁会替换完整的 `typert-loader.packages` 数组。上游组合新增其他 Typert 贡献者时，必须将其与 `file-reference`、`enterprise-account` 和 `merchant-report` 一并加入本 Bundle 补丁。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
