# NAS控制面板（fnOS Hardware Dashboard）

飞牛 OS（fnOS）上的硬件监控 + 系统设置面板：把原本需要 SSH 敲命令查看的 CPU、内存、温度、风扇、硬盘 SMART、阵列卡、存储卷等状态聚合到一个网页，并整合启动 / 电源 / CPU / SSH 等系统设置。

- 应用包名：`com.nasdash.panel`
- 当前版本：`1.2.1`
- 平台：x86（fnOS / Debian 12，内核 6.18）
- 后端：单文件 Flask 应用（`app/app.py`）
- 前端：Jinja2 模板 + 静态脚本/样式，另含自包含打包前端 `templates/vue/index.html`

## 主要功能

- 硬件配置检测：CPU / 显卡 / 主板 / 内存 / 网络 / 阵列卡与磁盘概览
- 阵列卡：识别 MegaRAID / HBA 直通 / 纯 SATA，显示型号、温度与物理盘
- 硬盘 SMART：健康、温度、转速、品牌、容量
- 系统资源：负载、内存、温度、风扇转速、电压、磁盘 I/O
- 风扇控制：预设档调速 + 自定义「温度 → PWM」曲线（静音 / 均衡 / 性能）
- 存储卷 / Docker：RAID 状态、挂载点、容器资源与端口
- 启动设置：GRUB 启动项参数编辑，`update-grub` / `grub-mkconfig` 生效
- 电源设置：电源键 / 重启键 / 休眠键 / 合盖动作（systemd-logind）
- CPU 设置：调频策略、频率上下限、能效偏好，开机自启生效
- SSH 设置：登录与转发策略、root 密码
- 设备信息：PCI / USB 设备与驱动
- 副屏分享：带随机令牌的只读监控大屏链接，可副屏常开或嵌入第三方面板

## 目录结构

```
nas-dash-panel/
├── manifest                 # FPK 应用清单（名称/版本/端口/描述/更新日志）
├── cmd/                     # 安装 / 启停 / 卸载回调脚本（bash）
│   ├── main                 # 应用启停入口
│   ├── install_callback      # 安装后自动安装依赖
│   └── uninstall_callback   # 卸载后保留/清除配置
├── config/                  # 应用级权限与资源声明（fpkg 规范）
├── wizard/                  # 安装向导说明（JSON）
└── app/
    ├── app.py               # Flask 后端主程序
    ├── config/              # 运行时权限 / 资源链接声明
    ├── docs/                # 使用手册
    ├── templates/
    │   ├── panel/           # Jinja2 页面模板 + 静态 CSS/JS
    │   └── vue/index.html   # 自包含打包前端（内嵌脚本与图标）
    └── ui/
        ├── config           # 桌面入口网关配置
        └── icons/          # 图标生成脚本
```

## 运行依赖

安装时由 `cmd/install_callback` 自动安装：`smartmontools`、`lm-sensors`、`mdadm`、`Flask`、`dmidecode`、`i2c-tools`、`ethtool`、`pciutils`、`usbutils`。

MegaRAID / HBA 阵列卡所需的 `storcli` 随官方 FPK 内置，落地到 `/opt/MegaRAID/storcli`。

## 说明与边界

- 本仓库由 FPK 安装包解包整理，**仅纳入源码与文本资源**（Python、HTML、JS、CSS、Markdown、配置、脚本、向导）。
- 未纳入 git 的内容：第三方二进制 `storcli64`、离线 `.deb` 依赖包、图标二进制（PNG）以及打包签名/校验产物（`META-INF`）。这些属于分发物或第三方组件，应以官方 FPK / Release 附件形式提供。
- 调试运行需在 fnOS 环境内自行安装上述依赖；直接在普通 Windows / 桌面 Linux 上无法访问硬件传感器与磁盘信息。
- 服务默认监听本地兜底端口 `9800`，经飞牛统一网关按前缀 `/app/com-nasdash-panel` 转发；请勿直接对外暴露本地服务端口。

## 更新日志（节选）

- 1.2.1 副屏监控大屏改版：顶部 CPU / 内存 / 网络 / GPU / 硬盘 一排深色紧凑卡片，占用率圆环呈现，网络收发与硬盘读写速率一目了然；只读接口补充 GPU 温度占用与整机硬盘读写速率，无数据卡片自动隐藏。
- 1.2.0 新增「副屏分享」：带随机令牌的只读大屏链接，可在副屏常开或嵌入 Homepage/Dashy 等第三方面板；支持显示模块、刷新间隔、链接有效期与嵌入来源限制，可重置或吊销。
- 1.1.6 散热与供电安全加固：默认不抢控风扇；风扇保底占空下限；温度读数不可用时优先交还；预热延迟与错峰扫盘；CPU 频率上下限合法性校验。
