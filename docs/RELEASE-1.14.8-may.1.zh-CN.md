# May Route 1.14.8-may.1

同步官方稳定版 [sing-box 1.14.8](https://github.com/SagerNet/sing-box/releases/tag/v1.14.8)，构建工具链更新为 Go 1.26.11。配套 May Core 标签和提交固定在 `core-source.json`，不跟随开发分支或预览版。

包含官方 1.14.5 至 1.14.8 的 DNS 连接复用、接口变化、UDP/TUN、HTTP、TLS/Reality、代理组缓存及依赖修复。保留 May 的原生 XHTTP、四模式、独立下载身份、认证、XMux 和连接池生命周期。

继续包含 1.14.4-may.4 的故障切换总开关即时保存，以及入口编辑记忆、代理守护、完整节点名称和响应式卡片显示。切换上游基础版本后修订号从 1 开始；本版高于 1.14.4-may.4。

源码合并、协议和配置兼容性验证与安装包发行分别记录，见[同步记录](UPSTREAM-SING-BOX-1.14.8-2026-12-10.zh-CN.md)。更新不自动重新导入配置、重载正在使用的应用、切换系统代理／TUN 或升级 VPS 服务。
