# ClipVault 自定义平台适配器接口规范（ADAPTER_SPEC.md）

任何用户想把 ClipVault 接到自己常用的视频平台（如 B站、小红书、YouTube、快手、微信视频号等），只需把本文档发给你的 AI Agent：
> 「请按 ClipVault 的 `ADAPTER_SPEC.md` 帮我写一个 `<平台名>` 适配器放到 `app/src/adapters/<platform_id>/` 目录里。」

ClipVault 会自动扫描 `app/src/adapters/*/adapter.json`，无需改动核心代码即可接入。

---

## 一、目录结构

```text
app/src/adapters/<platform_id>/
├── adapter.json          # 插件声明清单
└── fetch_<platform>.py   #（或 .mjs）统一 CLI 实现
```

## 二、`adapter.json` 声明格式

```json
{
  "id": "bilibili",
  "name": "哔哩哔哩 B站",
  "short": "B站",
  "runner": "python",
  "entry": "fetch_bilibili.py",
  "scopes": ["favorite", "like"],
  "login_url": "https://www.bilibili.com/"
}
```

## 三、脚本必须支持的 3 个标准子命令（全部输出单行 UTF-8 JSON 到 stdout）

### 1. 首次扫码登录：`--action login --auth-file <path>`
- 弹出可见浏览器窗口打开平台登录页，等待用户手动完成登录（严禁自动绕过验证码），保存 Cookie 到 `--auth-file`（JSON 数组）。
- 返回：`{"ok": true, "account_label": "用户昵称或已登录"}`

### 2. 登录态检查：`--action check-auth --auth-file <path>`
- 校验本地登录态是否仍有效。
- 返回：`{"ok": true, "connected": true, "account_label": "..."}` 或 `{"ok": false, "connected": false, "status": "auth_expired", "reason": "登录已过期"}`

### 3. 拉取目录：`--action catalog --auth-file <path> --scopes favorite,like --max-items 200`
- 轻量只拉取元数据（不下载视频流），返回：
```json
{
  "ok": true,
  "platform": "bilibili",
  "status": "ok",
  "items": [
    {
      "platform": "bilibili",
      "video_id": "BV1xx411c7mD",
      "url": "https://www.bilibili.com/video/BV1xx411c7mD",
      "title": "原视频标题或文案",
      "author": "UP主昵称",
      "published_at": "2026-12-10",
      "duration": 325,
      "digg_count": 12400,
      "comment_count": 430,
      "cover_url": "https://...",
      "source_list": "收藏",
      "stream_url": ""
    }
  ]
}
```
*(若遇风控/验证码/掉线，立刻停止并返回 `"status": "auth_expired"` 或 `"status": "captcha_blocked"`，严禁死循环硬重试。)*

### 4. 下载单条视频流：`--action download --auth-file <path> --video-id <id> --url <url> --out <mp4_path>`
- 下载单条视频到 `--out` 路径。
- 成功返回：`{"ok": true, "path": "<mp4_path>", "size_bytes": 1234567}`
- 失效/私密/不可下载诚实返回：`{"ok": false, "status": "video_unavailable", "reason": "视频已删除或设私密"}`（主程序将自动降级为 `L1 轻量穿透`，不会中断整批任务）。

### 5. 可选单链接连通性自测：`--action probe-url --auth-file <path> --url <url>`
- 供设置页「单链接平台自测器」轻量探测适配器连通性：**仅读取元数据，严禁下载大视频、严禁绕过验证码、严禁写库**。
- 成功返回：
```json
{
  "ok": true,
  "platform": "bilibili",
  "status": "ok",
  "video_id": "BV1xx411c7mD",
  "title": "视频标题",
  "author": "UP主昵称",
  "duration_sec": 325,
  "media_kind": "video",
  "has_stream": true,
  "has_official_subtitle": true,
  "comments_available": true
}
```
- 遇风控/掉线诚实返回：`{"ok": false, "status": "captcha_blocked" | "auth_expired" | "video_unavailable", "reason": "..."}`。
- 若第三方自定义插件尚未实现 `probe-url`，主程序会自动回退调用 `check-auth`。
