# Agent Note: Enterprise bootstrap key lifecycle uses expiry only

Status: implemented

[English](2026-11-24-enterprise-bootstrap-expiry-only.md) | 中文

## Problem

bootstrap 的 `modelGateway.renewable` 重复表达了 `expiresAt` 已经承载的生命周期信息，Desktop 还据此推断出响应无法证明的租户到期原因。该值为 `false` 时，即使租户仍然有效，系统也可能提前停止续期。后端 `B0475` 也为租户过期保留了网关专用响应路径，而现有认证与网关失败已经足够。

## Decision

企业 bootstrap 响应包含 `baseUrl`、`apiKey`、可选 `expiresAt` 和 `configVersion`，不包含 `renewable`。旧后端响应如果仍带该字段，Desktop 会忽略并剥离，不验证也不据此执行逻辑。

Desktop 根据 `expiresAt` 调度 Key 续期。只有最后一次成功 bootstrap 与续期窗口内的新 bootstrap 返回相同 `expiresAt` 时，续期才暂停。账号通知只有一种 kind，不再携带原因字段。

`B0475` 不再进入 Desktop 映射，也不触发租户到期退出登录。后端使用其余已记录的认证与网关失败。

## Alternatives considered

- **继续接收 `renewable` 但只忽略 false。** 这会保留冗余生命周期输入和两个事实来源，且容易让后续消费者恢复错误的原因推断。
- **保留租户专属文案但删除字段。** Desktop 仍无法证明原因是租户过期。
- **把 `B0475` 保留为兼容别名。** 后端正在直接修改协议，保留网关专用错误路径会继续维护产品不再需要的行为。

## Consequences

Key 生命周期现在只有一个持久输入 `expiresAt`。现有 access token 和网关 Key 仍可使用到该时间；`expiresAt` 停滞仍会可见并停止续期循环。

旧后端在 JSON 层仍暂时兼容，因为 bootstrap 会剥离未知字段。`B0475` 不再退出账号；仍返回该错误码的后端已偏离当前协议，必须与 Desktop 客户端同步升级。
