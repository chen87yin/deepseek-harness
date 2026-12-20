---
kind: upgrade-guide
description: "Ecom Agent Bridge report requests now select their Skill per call and require the target shop name."
---

# Ecom Agent Bridge report requests select their Skill and shop

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-ecom-agent-bridge` no longer accepts the `reportSkillName` configuration field. `bridge.generateReport` now requires `skillName` and `shopName`, so callers using the profile, a patch, or the local Named Pipe protocol must provide the report Skill and target shop for each request.

## Migration

1. Remove `reportSkillName` from the bridge configuration in `cordis.yml`, a profile, a patch, or an overlay file. Keep `loginSkillName`.
2. Add the kebab-case Skill name and nonblank shop name to every `bridge.generateReport` request:

   ```json
   {
     "bridgeSessionId": "report:123:attempt:1",
     "workspaceDirectory": "C:\\jobs\\123\\attempt-1",
     "skillName": "ecommerce-weekly-report",
     "shopName": "南窗物香氛旗舰店"
   }
   ```

3. Change caller code to read the Skill name and one shop name from its report claim or another request source instead of deployment constants.
4. Restart the DSH profile and confirm its configuration loads. Send one report request and confirm the temporary report Agent renders the requested Skill and exposes the requested shop name.
