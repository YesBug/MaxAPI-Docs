# MaxAPI 开发者文档

[中文](https://maxapi.mintlify.site/cn/guides/quickstart) · [English](https://maxapi.mintlify.site/en/guides/quickstart) · [模型广场](https://maxapi.ai/models)

Mintlify 从 `codex/maxapi-gateway-docs` 发布。站点使用 `docs.json` 配置，中文优先。`cn/guides` 和 `en/guides` 下的页面成对维护。`scripts/reference.py` 负责生成中英文 OpenAPI 规范和 `api` 目录中的接口页。通用语言模型、音频、图像与用量协议在 `scripts/protocols.py` 维护。双语应用教程、账户 API 和常见问题分别位于每种语言的 `apps`、`account` 与 `faq` 目录。

## 本地预览与检查

使用 Python 3.9+、Node.js 22 或 24、Bash 和 Mintlify CLI。本次验证使用 Mintlify CLI 4.2.1189。

```bash
npm install -g mint@4.2.1189
python3 scripts/reference.py
python3 scripts/check.py --live
mint validate
mint broken-links
mint dev
```

## 版本更新

1. 网关升级或模型上下架时运行 `python3 scripts/check.py --live`。脚本仅读取公开的站点信息与价格目录，核对版本、基础地址、模型集合和路径。离线检查时去掉 `--live`。
2. 确认公开目录变化后，运行 `python3 scripts/catalog.py` 刷新两种语言的模型目录快照。该脚本只写入公开模型 ID 和协议路径。若出现新端点，先补全对应的协议定义、导航与示例。
3. 比对实际请求校验、任务返回字段、模型权限和计费规则。更新双语指南与 `scripts/reference.py` 后重新生成。价格与额度以控制台为准。不要提交密钥、客户数据、内部地址或真实任务素材。
4. 运行上述检查。预览根路径、语言切换、快速开始和 API 参数。自动检查不会验证计费结果或替代实际模型调用。
5. 将审核通过的变更推送至发布分支，在 Mintlify 的 Publishes 检查构建及正式页面。回滚使用 `git revert` 保留提交历史。
