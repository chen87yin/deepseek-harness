# DeepSeek Harness 二次开发交接提示

本文件是 `chen87yin/deepseek-harness` Fork 的本地开发交接说明，不是 DeepSeek Harness 上游产品文档。新会话开始处理代码、运行命令、安装依赖、测试、构建或打包前，先阅读本文件和仓库根目录的 `AGENTS.md`。

## 默认工作目录

后续所有命令都在以下目录执行：

```text
D:\Workspace\deepseek-harness-custom
```

每次开始任务时先切换到该目录并确认路径：

```powershell
Set-Location D:\Workspace\deepseek-harness-custom
Get-Location
```

原来的官方仓库 `D:\Workspace\deepseek-harness` 只作为上游参考，不应在其中继续二次开发或创建业务提交。除非用户明确要求检查上游实现，否则新会话不进入该目录修改文件。

## 仓库与分支

| 名称 | 地址或分支 | 用途 |
|---|---|---|
| `origin` | `https://github.com/chen87yin/deepseek-harness.git` | 个人 Fork，保存二次开发提交 |
| `upstream` | `https://github.com/deepseek-ai/deepseek-harness.git` | DeepSeek 官方仓库，只读上游 |
| `custom/main` | 跟踪 `origin/custom/main` | 长期二次开发集成分支 |
| `feature/*` | 从 `custom/main` 创建 | 单个功能或修复的短期分支 |

不要在 `master` 上开发。`master` 用于跟随 Fork 的默认分支；长期定制提交进入 `custom/main`。

## 每个会话的启动检查

先检查当前分支和未提交改动：

```powershell
git status --short --branch
git branch -vv
git fetch upstream --prune --tags
```

已有未提交改动属于当前用户，必须先识别并保留。修改前确认当前分支是 `custom/main` 或专门的功能分支。

## 功能开发流程

从最新的长期开发分支创建短期功能分支：

```powershell
git switch custom/main
git pull --ff-only origin custom/main
git switch -c feature/describe-the-change
```

完成实现和针对性验证后提交并推送：

```powershell
git add <changed-files>
git commit -m "<concise description>"
git push -u origin feature/describe-the-change
```

功能分支通过合并请求进入 `custom/main`，由开发负责人审阅。功能分支合并后删除，下一项工作重新从 `custom/main` 创建。

## 同步上游

先更新官方引用、Fork 的 `master` 和长期开发分支：

```powershell
git fetch upstream --prune --tags

git switch master
git merge --ff-only upstream/master
git push origin master

git switch custom/main
git merge master
```

`custom/main` 已推送到远端并供后续工作使用时，使用合并提交向前同步，不重写其公共历史。只有尚未共享的个人功能分支可以在合并前使用 `rebase` 整理历史。

同步后安装依赖并运行受影响的验证：

```powershell
pnpm install
pnpm run build:artifacts
pnpm run build:check
```

上游改动较多时，先运行仓库规定的聚焦测试，再根据改动范围运行快照、文档或端到端检查。不要默认运行完整测试矩阵。

## 二次开发放置规则

所有新增行为优先使用 Cordis 扩展点、profile、bundle 或 patch 实现。修改 `packages/` 前阅读 `docs/architecture.md`，并按照 `docs/defensive-patterns/README.md` 检查生命周期、并发、子进程和清理规则。

自有功能尽量集中在独立目录，例如 `packages/downstream/`。不得修改 `vendor/`。如果必须修改上游文件，减少修改范围，并在提交说明中明确列出这些路径，便于每次同步上游时重点检查冲突。

模型可见的新输入必须可从 Session 日志重建。新增持久状态、工具、模型适配器、命令或 UI 时，使用 `docs/architecture.md` 中对应的扩展点，不直接修改 `agent-loop`。

## 本地验证与打包

本地环境当前使用 Node `v24.9.0` 和 pnpm `11.28.5`。依赖已从本机 pnpm store 完成离线安装。

Windows 验证安装包使用：

```powershell
pnpm run package:desktop:win:x64:unsigned -- --build-version <confirmed-version>
```

macOS 包必须在 macOS 构建主机或已配置的 macOS Runner 上生成，不能在当前 Windows x64 主机交叉生成。

网络证书异常时，Node 下载可使用：

```powershell
$env:NODE_OPTIONS='--use-system-ca'
```

Electron 下载可从镜像获取同版本文件：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
```

这些环境变量只用于当前进程，不写入仓库配置。

## 当前环境注意事项

当前 Windows 用户级 Git 配置 `C:/Users/admin/.gitconfig` 设置了 `http.sslVerify=false`。这会关闭 HTTPS 证书校验，存在安全风险。不要静默修改该设置；恢复证书校验前，应确认是否需要企业代理根证书，并为 Git 配置正确的 `http.sslCAInfo`。

当前机器没有安装 GitHub CLI `gh`。GitHub Fork 已创建，日常 Git 拉取和推送不依赖 `gh`。

## 交接完成标准

结束一次任务时，报告实际使用的分支、修改文件、已运行的检查、未运行的检查及原因、未提交改动和仍需用户处理的外部操作。工作流或目录约定变化时同步更新本文件。
