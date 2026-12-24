# May Route 文档

[项目首页](../README.md) · [Windows x64 安装包](https://github.com/mxh110708/may-route-desktop/releases/latest) · [English guide](USER-GUIDE.en.md)

## 使用与排错

| 现在要做什么 | 从哪里开始 | 如何确认结果 |
| --- | --- | --- |
| 首次安装或从旧版更新 | [安装、更新与数据](USER-GUIDE.zh-CN.md#安装更新与数据) | 核对版本和安装包摘要，再检查已有配置、服务与数据位置。 |
| 使用 Manager 导出的配置 | [导入和启动](USER-GUIDE.zh-CN.md#导入和启动) · [端口](PROXY-PORTS.zh-CN.md) | 当前配置已加载，目标程序的请求出现在连接记录中。 |
| 排查规则、全局或直连的差异 | [两类模式](USER-GUIDE.zh-CN.md#两类模式) · [排错](TROUBLESHOOTING.zh-CN.md) | 先确认请求进入 Route，再查域名、规则和最终出口。 |
| 设置自动切换 | [使用步骤](USER-GUIDE.zh-CN.md#自动故障切换) · [策略和阈值](PRIORITY-FAILOVER.zh-CN.md) | 区分实际监测入口与编辑组，确认开关和组内顺序分别保存成功。 |
| 对比延迟或处理更新失败 | [测量口径](LATENCY-MEASUREMENT.zh-CN.md) · [更新连接](UPDATE-CONNECTION.zh-CN.md) | 区分节点测速、业务请求和更新器连接，分别记录目标与失败阶段。 |

## 维护与版本

[1.14.8-may.2 说明](RELEASE-1.14.8-may.2.zh-CN.md)记录产品更名后的安装与更新变化。[上游 1.14.8 同步记录](UPSTREAM-SING-BOX-1.14.8-2026-12-10.zh-CN.md)说明本轮核心的来源和测试范围。

- [开发与配套](DEVELOPMENT.zh-CN.md)说明 Desktop、Dashboard 和 Core 的检出顺序、版本锁与检查命令。
- [实现说明](../CUSTOM.md)、[公开规则缓存](public-rule-cache.md)和[代理健康记录](proxy-health.md)用于追查实现。带版本的旧策略按对应版本阅读。
- [历史索引](HISTORY.md)保留旧安装身份、性能实验和历次发行记录。操作当前版本请使用上表。
