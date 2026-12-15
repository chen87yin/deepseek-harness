# 上游补丁

[English](README.md) | 中文

本目录把不可避免的上游文件修改保存为按顺序排列、可独立审查的补丁。`manifest.json` 是补丁顺序、关注点、所有者、原因、验证命令、文件覆盖和不可打补丁生成产物的权威来源。

维护者规则见 [AGENTS.md](AGENTS.md)。验证命令会拒绝未分配或重复分配路径、缺失或陈旧的补丁文件，以及不再匹配当前相对记录基线 diff 的补丁集。

不可变的 `custom-upstream-base-0.2.3-alpha.4` 标签指定补丁对应的官方提交。请与定制分支一起推送该标签，使新的克隆能够验证并应用补丁集。

检出或合并基线后应用完整补丁集：

```sh
pnpm exec tsx scripts/downstream/apply-upstream-patches.ts
```

仅在已应用的定制分支上生成或刷新补丁文件：

```sh
pnpm exec tsx scripts/downstream/generate-upstream-patches.ts
```

验证每个补丁为最新、可应用到记录的基线，并确认每个上游变更文件只有一个所有者：

```sh
pnpm exec tsx scripts/downstream/check-upstream-patches.ts
```

生成目录、图、锁文件、文档投影和验收快照会在补丁应用后重新生成。它们绝不手工编辑进补丁。
