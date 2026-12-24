---
description: "在 profile 启动前，从配对的 Web 或 Desktop profile 同步启用的官方连接器 bundle。"
kind: "package-library"
---

# @deepseek-ai/dsh-profile-connector-sync

[English](README.md) | 中文

## 概述

在 profile 加载前，于同一个 Harness home 的 Web 与 Desktop profile 之间同步已启用的官方连接器 bundle。用户在其中一个端启用连接器后，另一端无需重复安装即可使用；每个连接器仍独立管理自己的账号授权。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

### 何时使用

在 profile 组合前，于启动器中为 `web` 和 `desktop` profile 使用此库。`web` 的配对 profile 是同一 `$DSH_HOME/profiles` 目录下的 `desktop`，反之亦然。其他 profile 名称会被忽略。

### 入口

```ts
import { syncConnectorProfiles } from '@deepseek-ai/dsh-profile-connector-sync'

const result = await syncConnectorProfiles({ home, profile: 'web', profileDir, installAnchor, cwd })
```

当配对 profile 启用某个官方连接器时，当前 profile 若缺少依赖，会安装并激活该依赖；若依赖已安装但 bundle 未启用，则会启用它。当前 profile 中已有的连接器状态不会被关闭或删除。`result.changed` 要求启动器在组合前重新加载 profile。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

此库读取两个 profile 的 manifest，将配对 profile 中已启用的 bundle 与 `CONNECTOR_BUNDLES` 取交集，并计算只增不减的同步计划。缺失包会在 profile 写锁下通过 `runProfilePnpm` 按配对 profile 记录的包规格安装；已安装但未启用的 bundle 会通过原子写入追加到当前 profile 的 `dsh.profile.bundles`。包管理器失败时当前 profile 保持不变并记录警告，不会阻塞启动。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [官方 bundle](../../util/official-bundles/README.zh.md)——管理官方连接器包目录。
- [插件管理器](../../boot/plugin-manager/README.zh.md)——管理 profile 包安装与 bundle 激活。
- [应用启动](../../boot/app-boot/README.zh.md)——管理 profile 加载与组合。

-----

<a id="model-experience"></a>
## 模型体验

间接影响，通过它安装或启用的连接器 bundle；每个连接器自行管理其面向模型的 skill 和工具贡献。

#### KV Cache 影响

启用连接器会按该连接器的文档改变后续请求；此库自身不增加模型上下文。

## 已知限制和后续工作

<a id="known-limitations-and-deferred-work"></a>

- **仅限官方连接器**——只同步 `CONNECTOR_BUNDLES` 中列出的包。
- **仅限同一 home 的 Web 与 Desktop profile**——不同 Harness home 或不同机器上的 profile 不参与同步。
- **同步只增不减**——关闭或卸载连接器不会同步到另一端；已经运行的配对 profile 只有下次启动时才会收到变化。
- **启动时安装依赖**——缺少连接器时，profile 需要先具备包管理器访问能力才能加载它。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
