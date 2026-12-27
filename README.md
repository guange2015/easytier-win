# EasyTier Win

Windows x64 便携版。已包含 EasyTier 2.7.2 内核、CLI 和 Wintun 0.14.1，无需另装 EasyTier、NSH 或 Node.js。

![EasyTier Win 已连接时的本机网络状态和对等节点列表](docs/easytier-connected.webp)

## 运行

1. 将 ZIP 完整解压到可信、可写的文件夹。保留 `EasyTier.exe` 和旁边的 `nsh` 目录，程序从 `nsh\assets\runtime` 运行随包内核和 CLI。
2. 从托盘完全退出旧版，双击 `EasyTier.exe` 并同意 Windows 管理员权限请求。Windows 创建虚拟网卡时仍可能安装或使用系统驱动。
3. 输入网络名称、密钥与一个接入地址，例如 `tcp://example.com:11010`。请替换为自己的节点。虚拟 IPv4 留空时由 EasyTier 自动分配，也可以填入本机在该网络中的固定 IPv4 地址。请避免与其他设备冲突。
4. 看到“已连接”表示已取得本机虚拟 IPv4 并发现至少一个对等节点。列表每 3 秒更新，包含直连和中转节点。若一直等待节点，请检查网络名称、密钥和节点地址。

最小化和关闭窗口都会隐藏到系统托盘。单击托盘图标或再次打开程序可恢复窗口。右键托盘菜单可以断开或退出。退出时只结束本程序启动的内核。

## 运行方式和限制

- 仅支持一个主动连接的网络。使用 `--no-listener`，不开放 EasyTier 入站监听端口。管理 RPC 使用随机的本机回环端口和独立实例名。
- 点击连接并通过输入校验后，网络名称、接入节点和虚拟 IP 会保存到 `nsh\config\connection.json`。下次启动会回填，不会自动连接。
- 密钥默认不保存。勾选“记住密钥”后会随配置明文保存。取消勾选并再次连接可移除已保存的密钥。启动内核用的临时明文配置也只写入此目录，首次成功查询或断开时删除，意外中止后下次打开会尝试清理。
- 迁移时先从托盘退出，然后复制整个文件夹。升级时可将旧包的 `nsh\config` 复制到新包相同位置。若两台电脑同时使用，请配置不同的虚拟 IP。分享程序时使用原始 ZIP，避免带出个人配置。
- NSH 运行时日志和 Windows 驱动记录可能保留在系统目录中。连接设置不依赖这些记录。

## 随包组件

- [EasyTier 2.7.2 源码](https://github.com/EasyTier/EasyTier/tree/v2.7.2) 和 [官方发布包](https://github.com/EasyTier/EasyTier/releases/tag/v2.7.2)，许可证见 `licenses\EasyTier-LGPL-3.0.txt` 和 `licenses\GPL-3.0.txt`。
- [Wintun 0.14.1](https://www.wintun.net/builds/wintun-0.14.1.zip) 的 AMD64 签名 DLL，许可见 `licenses\Wintun.txt`。
- [Native Shell 0.11.1](https://github.com/longbridge/nsh/tree/v0.11.1)，许可见 `licenses\NSH-Apache-2.0.txt`。

## 本地开发

在项目根目录用 PowerShell 7 执行以下命令。开发模式使用 PATH 中的 EasyTier。打包脚本默认从 Scoop 目录取文件，也可以用 `-RuntimeDir` 指定 EasyTier 2.7.2 Windows x64 官方包解压后包含内核的目录。

```powershell
$nsh = ".\.tools\nsh\bin\nsh.exe"
& $nsh check
& $nsh test
& $nsh run --target windows
pwsh -File .\package-windows.ps1
```

发布请使用上面的打包脚本。它会保留 NSH 原有清单中的高 DPI 和控件设置，嵌入 `requireAdministrator`，再生成 `.nsh\v<版本>\EasyTier.zip`。`nsh run` 开发宿主和直接运行 `nsh package` 的产物不会自动请求提权。

`App.tsx` 管理窗口和托盘，`src/Dashboard.tsx` 渲染表单和节点表，`src/session.ts` 管理进程和轮询，`src/network.ts` 负责校验与解析。
