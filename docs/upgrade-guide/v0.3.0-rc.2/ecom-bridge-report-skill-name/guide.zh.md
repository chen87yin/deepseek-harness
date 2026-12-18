---
kind: upgrade-guide
description: "Ecom Agent Bridge 报表请求改为每次调用选择 Skill，并要求提供目标店铺名称。"
---

# Ecom Agent Bridge 报表请求选择各自的 Skill 和店铺

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-ecom-agent-bridge` 不再接受 `reportSkillName` 配置字段。`bridge.generateReport` 现在要求提供 `skillName` 和 `shopName`，因此使用 profile、补丁或本地 Named Pipe 协议的调用方都必须为每次请求指定报表 Skill 和目标店铺。

## 迁移

1. 从 `cordis.yml`、profile、补丁或叠加文件中的 Bridge 配置删除 `reportSkillName`，保留 `loginSkillName`。
2. 在每个 `bridge.generateReport` 请求中加入 kebab-case 格式的 Skill 名称和非空店铺名称：

   ```json
   {
     "bridgeSessionId": "report:123:attempt:1",
     "workspaceDirectory": "C:\\jobs\\123\\attempt-1",
     "skillName": "ecommerce-weekly-report",
     "shopName": "南窗物香氛旗舰店"
   }
   ```

3. 修改调用方代码，从报表 claim 或其他请求来源读取 Skill 名称和一个店铺名称，不再使用部署常量。
4. 重启 DSH profile 并确认配置能够加载。发送一次报表请求，确认临时报表 Agent 渲染了请求指定的 Skill 并收到请求指定的店铺名称。
